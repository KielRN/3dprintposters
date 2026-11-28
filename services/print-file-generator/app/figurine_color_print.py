"""Normalize painted 3MF packages without re-meshing or re-exporting their painting.

Only units, vertex coordinates and transform translations/build scale are changed.
Material resources, per-face paint attributes and every non-model ZIP entry survive.
"""

from __future__ import annotations

import hashlib
import io
import itertools
from collections import deque
import posixpath
from pathlib import Path
from urllib.parse import urlsplit
import zipfile
import xml.etree.ElementTree as ET

import numpy as np

from .models import FigurineColorPrintNormalizeRequest
from .storage import StorageAdapter, artifact_path

CORE = "http://schemas.microsoft.com/3dmanufacturing/core/2015/02"
PRODUCTION = "http://schemas.microsoft.com/3dmanufacturing/production/2015/06"
UNIT_MM = {"micron": 0.001, "millimeter": 1.0, "centimeter": 10.0,
           "inch": 25.4, "foot": 304.8, "meter": 1000.0}
DIMENSION_TOLERANCE_MM = 0.25
BODY_HEIGHT_TOLERANCE_MM = 0.05
SURFACE_PROOF_MAX_TRIANGLES = 8_000_000


def _transform(element: ET.Element, unit: float = 1.0) -> np.ndarray:
    result = np.eye(4)
    raw = element.get("transform")
    if raw:
        values = np.fromstring(raw, sep=" ")
        if len(values) != 12 or not np.isfinite(values).all():
            raise ValueError("Invalid 3MF scene transform.")
        result[:3, :] = values.reshape(4, 3).T
        result[:3, 3] *= unit
    return result


def _set_transform(element: ET.Element, matrix: np.ndarray) -> None:
    element.set("transform", " ".join(format(v, ".17g") for v in matrix[:3, :].T.flat))


class _PaintedPackage:
    def __init__(self, payload: bytes):
        try:
            with zipfile.ZipFile(io.BytesIO(payload)) as archive:
                if sum(item.file_size for item in archive.infolist()) > 1024 ** 3:
                    raise ValueError("3MF package expands beyond the supported size.")
                self.entries = {item.filename: archive.read(item) for item in archive.infolist()}
        except zipfile.BadZipFile as exc:
            raise ValueError("Painted model is not a valid 3MF ZIP package.") from exc
        self.models = {}
        self.namespaces = {}
        try:
            for name, data in self.entries.items():
                if not name.lower().endswith(".model"):
                    continue
                # iterparse returns ('start-ns', (prefix, uri)) pairs.
                namespaces = dict(value for _, value in ET.iterparse(io.BytesIO(data), events=["start-ns"]))
                self.namespaces[name] = namespaces
                self.models[name] = ET.fromstring(data)
            rels = ET.fromstring(self.entries["_rels/.rels"])
            targets = [r.get("Target", "") for r in rels if r.get("Type", "").endswith("/3dmodel")]
            if len(targets) != 1:
                raise ValueError("3MF must identify exactly one root model.")
            self.root_name = self._resolve("", targets[0])
            if self.root_name not in self.models:
                raise ValueError("3MF root model is missing.")
        except (ET.ParseError, KeyError) as exc:
            raise ValueError("3MF model XML or root relationship is invalid.") from exc
        self.units = {}
        for name, model in self.models.items():
            unit = model.get("unit", "millimeter")
            if unit not in UNIT_MM:
                raise ValueError(f"Unsupported 3MF unit: {unit}")
            self.units[name] = UNIT_MM[unit]

    @staticmethod
    def _resolve(current: str, target: str) -> str:
        path = posixpath.normpath(target.lstrip("/") if target.startswith("/") else posixpath.join(posixpath.dirname(current), target))
        if path.startswith("../") or path == "..":
            raise ValueError("3MF component path leaves the package.")
        return path

    def mesh_mm(self):
        import trimesh

        parts = []
        visited_count = 0

        def visit(name, object_id, transform, ancestors):
            nonlocal visited_count
            visited_count += 1
            key = (name, object_id)
            if key in ancestors or visited_count > 100000:
                raise ValueError("3MF contains cyclic or excessive components.")
            if name not in self.models:
                raise ValueError("3MF component model is missing.")
            obj = self.models[name].find(f"{{{CORE}}}resources/{{{CORE}}}object[@id='{object_id}']")
            if obj is None:
                raise ValueError("3MF references a missing object.")
            mesh = obj.find(f"{{{CORE}}}mesh")
            if mesh is not None:
                vertices = np.array([[float(v.get(axis, "nan")) for axis in ("x", "y", "z")]
                                     for v in mesh.findall(f"{{{CORE}}}vertices/{{{CORE}}}vertex")])
                indices = np.array([[int(t.get(axis, "-1")) for axis in ("v1", "v2", "v3")]
                                    for t in mesh.findall(f"{{{CORE}}}triangles/{{{CORE}}}triangle")], dtype=int)
                if vertices.size == 0 or indices.size == 0 or indices.min() < 0 or indices.max() >= len(vertices):
                    raise ValueError("3MF mesh is empty or has invalid triangle indices.")
                vertices *= self.units[name]
                part = trimesh.Trimesh(vertices=vertices @ transform[:3, :3].T + transform[:3, 3],
                                       faces=indices, process=False)
                part.remove_unreferenced_vertices()
                parts.append(part)
            for component in obj.findall(f"{{{CORE}}}components/{{{CORE}}}component"):
                external = component.get(f"{{{PRODUCTION}}}path")
                child_name = self._resolve(name, external) if external else name
                visit(child_name, component.get("objectid", ""),
                      transform @ _transform(component, self.units[name]), ancestors | {key})

        root = self.models[self.root_name]
        for item in root.findall(f"{{{CORE}}}build/{{{CORE}}}item"):
            if item.get("printable", "true") in ("false", "0"):
                continue
            visit(self.root_name, item.get("objectid", ""), _transform(item, self.units[self.root_name]), set())
        if not parts:
            raise ValueError("3MF has no printable build geometry.")
        mesh = trimesh.util.concatenate(parts)
        vertices = mesh.vertices
        dimensions = np.ptp(vertices, axis=0)
        if not np.isfinite(vertices).all() or np.any(dimensions <= 0):
            raise ValueError("3MF has non-finite or degenerate geometry.")
        return mesh

    def dimensions_mm(self) -> np.ndarray:
        return self.mesh_mm().extents

    def normalize(self, scale: float, translation: np.ndarray) -> bytes:
        for name, root in self.models.items():
            unit = self.units[name]
            root.set("unit", "millimeter")
            for vertex in root.findall(f".//{{{CORE}}}vertices/{{{CORE}}}vertex"):
                for axis in ("x", "y", "z"):
                    vertex.set(axis, format(float(vertex.get(axis)) * unit, ".17g"))
            for component in root.findall(f".//{{{CORE}}}components/{{{CORE}}}component"):
                if component.get("transform"):
                    _set_transform(component, _transform(component, unit))
            for item in root.findall(f"{{{CORE}}}build/{{{CORE}}}item"):
                transform = _transform(item, unit)
                if name == self.root_name:
                    transform[:3, :] *= scale
                    transform[:3, 3] += translation
                _set_transform(item, transform)
            for prefix, uri in self.namespaces[name].items():
                if not (prefix.startswith("ns") and prefix[2:].isdigit()):
                    ET.register_namespace(prefix, uri)
            # Keep declarations used only by QName-valued extension metadata.
            serialized = ET.tostring(root, encoding="utf-8", xml_declaration=True)
            for prefix, uri in self.namespaces[name].items():
                declaration = f'xmlns:{prefix}=' if prefix else 'xmlns='
                if declaration.encode() not in serialized:
                    root.set(f"xmlns:{prefix}" if prefix else "xmlns", uri)
            self.entries[name] = ET.tostring(root, encoding="utf-8", xml_declaration=True)
        output = io.BytesIO()
        with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            for name, data in self.entries.items():
                archive.writestr(name, data)
        return output.getvalue()


def _check_job_scope(request: FigurineColorPrintNormalizeRequest) -> None:
    paths = [request.source_3mf_path, request.reference_glb_path, request.output_prefix]
    if any("/" in value or "\\" in value or value in (".", "..")
           for value in (request.uid, request.job_id)):
        raise ValueError("Invalid job scope identifiers.")
    if any(path.startswith("gs://") for path in paths):
        parsed = [urlsplit(path) for path in paths]
        prefix = f"/print-files/{request.uid}/{request.job_id}/"
        if any(p.scheme != "gs" or p.netloc != parsed[0].netloc
               or not p.path.startswith(prefix)
               or posixpath.normpath(p.path) != p.path for p in parsed):
            raise ValueError("Color-print paths must share the same bucket and uid/job scope.")
    else:
        # Local fixtures obey the same uid/job path segment boundary as GCS.
        scopes = []
        for value in paths:
            path = Path(value).resolve()
            boundary = next((i for i in range(len(path.parts) - 1)
                             if path.parts[i:i + 2] == (request.uid, request.job_id)), None)
            if boundary is None:
                raise ValueError("Color-print paths must share the uid/job scope.")
            scopes.append(path.parts[:boundary + 2])
        if len(set(scopes)) != 1:
            raise ValueError("Color-print paths must share the same uid/job scope.")


def _supplier_reference(payload: bytes):
    import trimesh

    scene = trimesh.load(io.BytesIO(payload), file_type="glb", force="scene", process=False)
    parts, body_faces = [], []
    for node in scene.graph.nodes_geometry:
        transform, name = scene.graph[node]
        mesh = scene.geometry[name].copy()
        mesh.apply_transform(transform)
        mesh.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2, [1, 0, 0]))
        mesh.apply_scale(1000.0)
        parts.append(mesh)
        body_faces.extend([name.startswith("supplier_body_")] * len(mesh.faces))
    if not parts or not any(body_faces) or all(body_faces):
        raise ValueError("Supplier reference must identify separate body and base geometry.")
    whole = trimesh.util.concatenate(parts)
    if not np.isfinite(whole.vertices).all():
        raise ValueError("Supplier reference has non-finite geometry.")
    return whole, np.array(body_faces, dtype=bool)


def _triangle_distance_squared(left: np.ndarray, right: np.ndarray) -> np.ndarray:
    """Best complete vertex correspondence, independent of triangle winding."""
    distances = np.full(len(left), np.inf)
    for permutation in itertools.permutations(range(3)):
        delta = left - right[:, permutation, :]
        distances = np.minimum(distances, np.einsum("ijk,ijk->ij", delta, delta).max(axis=1))
    return distances


def _match_triangles(actual: np.ndarray, reference: np.ndarray) -> np.ndarray:
    """Prove a triangle bijection with a maximum 0.25mm full-surface bound.

    Each triangle's three vertices must match a unique reference triangle. A
    barycentric point on either face then differs by at most that same bound.
    This conservative proof accepts paint/index/winding changes, not re-meshing.
    """
    from scipy.spatial import cKDTree
    from scipy.sparse import csr_matrix
    from scipy.sparse.csgraph import maximum_bipartite_matching

    if len(actual) != len(reference) or not len(actual):
        raise ValueError("Painted geometry changed topology; rebuild its body assembly before release.")
    tree = cKDTree(reference.mean(axis=1))
    distances, mapping = tree.query(actual.mean(axis=1), distance_upper_bound=DIMENSION_TOLERANCE_MM)
    if not np.isfinite(distances).all():
        raise ValueError("Painted geometry differs from the supplier reference by more than 0.25mm.")
    valid = np.zeros(len(actual), dtype=bool)
    tolerance_squared = DIMENSION_TOLERANCE_MM ** 2
    for start in range(0, len(actual), 20000):
        end = min(start + 20000, len(actual))
        valid[start:end] = (_triangle_distance_squared(actual[start:end], reference[mapping[start:end]])
                            <= tolerance_squared)
    counts = np.bincount(mapping, minlength=len(reference))
    needs_match = ~valid | (counts[mapping] > 1)
    if not needs_match.any():
        return mapping
    rows = np.flatnonzero(needs_match)
    reserved = np.zeros(len(reference), dtype=bool)
    reserved[mapping[~needs_match]] = True
    graph_rows, graph_cols = [], []
    # Exact duplicate faces/seams need a bijection too. Bound candidate count so
    # highly ambiguous geometry is rejected instead of allocating quadratically.
    for start in range(0, len(rows), 5000):
        subset = rows[start:start + 5000]
        _, candidates = tree.query(actual[subset].mean(axis=1), k=min(8, len(reference)),
                                   distance_upper_bound=DIMENSION_TOLERANCE_MM)
        if candidates.ndim == 1:
            candidates = candidates[:, None]
        for column in range(candidates.shape[1]):
            choices = candidates[:, column]
            eligible = choices < len(reference)
            eligible[eligible] &= ~reserved[choices[eligible]]
            selected = np.flatnonzero(eligible)
            if not len(selected):
                continue
            good = _triangle_distance_squared(actual[subset[selected]], reference[choices[selected]]) <= tolerance_squared
            graph_rows.extend((start + selected[good]).tolist())
            graph_cols.extend(choices[selected[good]].tolist())
    graph = csr_matrix((np.ones(len(graph_rows), dtype=np.int8), (graph_rows, graph_cols)),
                       shape=(len(rows), len(reference)))
    assigned = maximum_bipartite_matching(graph, perm_type="column")
    if np.any(assigned < 0):
        raise ValueError("Cannot prove painted geometry preserves the supplier body and base; rebuild its assembly.")
    mapping[rows] = assigned
    return mapping


def _single_face_bound(triangles: np.ndarray, reference_triangles: np.ndarray) -> np.ndarray:
    """Distance to one convex triangle bounds every barycentric point of a face."""
    import trimesh

    # A collapsed candidate triangle can yield a numerical NaN; it provides no
    # bound and must fall through to another candidate or the nearest-surface proof.
    with np.errstate(divide="ignore", invalid="ignore"):
        projected = trimesh.triangles.closest_point(
            np.repeat(reference_triangles, 3, axis=0), triangles.reshape(-1, 3)
        ).reshape(-1, 3, 3)
    bounds = np.linalg.norm(triangles - projected, axis=2).max(axis=1)
    return np.where(np.isfinite(bounds), bounds, np.inf)


def _directed_surface_proof(triangles: np.ndarray, reference, *, body_faces=None) -> dict:
    """Prove the entire directed surface distance, never infer it from samples.

    Faces pass either a convex single-reference-face bound or the 1-Lipschitz
    distance(center)+radius bound. Otherwise all four child faces must pass.
    Depth/work limits reject conservatively; they never waive the proof.
    """
    import trimesh
    from scipy.spatial import cKDTree

    reference_triangles = reference.triangles
    tree = cKDTree(reference_triangles.mean(axis=1))
    pending = deque((triangles[start:start + 5000], 0) for start in range(0, len(triangles), 5000))
    body_min, body_max = np.full(3, np.inf), np.full(3, -np.inf)
    checked, subdivisions = 0, 0
    tolerance = DIMENSION_TOLERANCE_MM

    def record(accepted, candidates):
        nonlocal body_min, body_max
        if body_faces is not None and len(accepted):
            body = accepted[body_faces[candidates]]
            if len(body):
                body_min = np.minimum(body_min, body.min(axis=(0, 1)))
                body_max = np.maximum(body_max, body.max(axis=(0, 1)))

    while pending:
        batch, depth = pending.popleft()
        checked += len(batch)
        if checked > SURFACE_PROOF_MAX_TRIANGLES:
            raise ValueError("Cannot prove painted geometry within the bounded surface-check budget.")
        centers = batch.mean(axis=1)
        _, choices = tree.query(centers, k=min(8, len(reference_triangles)))
        if choices.ndim == 1:
            choices = choices[:, None]
        remaining = np.ones(len(batch), dtype=bool)
        for column in range(choices.shape[1]):
            indices = np.flatnonzero(remaining)
            if not len(indices):
                break
            candidates = choices[indices, column]
            bounds = _single_face_bound(batch[indices], reference_triangles[candidates])
            accepted = np.isfinite(bounds) & (bounds <= tolerance)
            record(batch[indices[accepted]], candidates[accepted])
            remaining[indices[accepted]] = False
        batch, centers = batch[remaining], centers[remaining]
        if not len(batch):
            continue
        _, distances, candidates = trimesh.proximity.closest_point(reference, centers)
        if not np.isfinite(distances).all() or np.any(distances > tolerance):
            raise ValueError("Painted geometry differs from the supplier surface by more than 0.25mm.")
        single_bound = _single_face_bound(batch, reference_triangles[candidates])
        radii = np.linalg.norm(batch - centers[:, None, :], axis=2).max(axis=1)
        accepted = (single_bound <= tolerance) | (distances + radii <= tolerance)
        record(batch[accepted], candidates[accepted])
        batch = batch[~accepted]
        if not len(batch):
            continue
        _, corner_distances, _ = trimesh.proximity.closest_point(reference, batch.reshape(-1, 3))
        if not np.isfinite(corner_distances).all() or np.any(corner_distances > tolerance):
            raise ValueError("Painted geometry differs from the supplier surface by more than 0.25mm.")
        if depth >= 12:
            raise ValueError("Cannot prove painted geometry within the bounded surface-check depth.")
        a, b, c = batch[:, 0], batch[:, 1], batch[:, 2]
        ab, bc, ca = (a + b) / 2, (b + c) / 2, (c + a) / 2
        children = np.concatenate([np.stack([a, ab, ca], axis=1), np.stack([ab, b, bc], axis=1),
                                   np.stack([ca, bc, c], axis=1), np.stack([ab, bc, ca], axis=1)])
        subdivisions += len(batch)
        for start in range(0, len(children), 5000):
            pending.append((children[start:start + 5000], depth + 1))
    return {"bodyHeightMm": float(body_max[2] - body_min[2]),
            "checkedTriangles": checked, "subdividedTriangles": subdivisions}


def _verify_geometry(actual, reference, body_faces) -> dict:
    try:
        correspondence = _match_triangles(actual.triangles, reference.triangles)
    except ValueError:
        forward = _directed_surface_proof(actual.triangles, reference, body_faces=body_faces)
        reverse = _directed_surface_proof(reference.triangles, actual)
        return {"bodyHeightMm": forward["bodyHeightMm"],
                "bodyHeightSource": "measured_supplier_classified_surface",
                "geometryVerification": "symmetric_adaptive_surface_bound_0.25mm",
                "surfaceProof": {"forward": {k: v for k, v in forward.items() if k != "bodyHeightMm"},
                                 "reverse": {k: v for k, v in reverse.items() if k != "bodyHeightMm"}}}
    actual_body = actual.triangles[body_faces[correspondence]]
    return {"bodyHeightMm": float(np.ptp(actual_body[:, :, 2])),
            "geometryVerification": "bijective_triangles_max_vertex_distance_0.25mm"}


def normalize_color_print(request: FigurineColorPrintNormalizeRequest, *, storage: StorageAdapter) -> dict:
    _check_job_scope(request)
    package = _PaintedPackage(storage.read_bytes(request.source_3mf_path))
    reference_bytes = storage.read_bytes(request.reference_glb_path)
    supplier, body_faces = _supplier_reference(reference_bytes)
    reference = np.array([request.reference_dimensions_mm.x, request.reference_dimensions_mm.y,
                          request.reference_dimensions_mm.z])
    if request.body_height_mm > reference[2] + DIMENSION_TOLERANCE_MM:
        raise ValueError("Body reference height exceeds the supplier package height.")
    if np.any(np.abs(supplier.extents - reference) > DIMENSION_TOLERANCE_MM):
        raise ValueError("Supplier GLB dimensions differ from the assembly reference.")
    reference_body_height = float(np.ptp(supplier.triangles[body_faces, :, 2]))
    if abs(reference_body_height - request.body_height_mm) > BODY_HEIGHT_TOLERANCE_MM:
        raise ValueError("Supplier GLB body height differs from the assembly reference.")
    source = package.mesh_mm()
    measured = source.extents
    # Uniform least-squares fit across all axes; never stretch individual axes.
    scale = float(np.dot(measured, reference) / np.dot(measured, measured))
    if np.any(np.abs(measured * scale - reference) > DIMENSION_TOLERANCE_MM):
        raise ValueError("Painted 3MF proportions differ from the supplier reference by more than 0.25mm.")
    translation = supplier.bounds[0] - source.bounds[0] * scale
    payload = package.normalize(scale, translation)
    reopened_mesh = _PaintedPackage(payload).mesh_mm()
    reopened = reopened_mesh.extents
    if np.any(np.abs(reopened - reference) > DIMENSION_TOLERANCE_MM):
        raise ValueError("Exported painted 3MF dimensions do not match the supplier reference.")
    verification = _verify_geometry(reopened_mesh, supplier, body_faces)
    body_height = verification["bodyHeightMm"]
    if not np.isfinite(body_height) or abs(body_height - request.body_height_mm) > BODY_HEIGHT_TOLERANCE_MM:
        raise ValueError("Measured painted body geometry height differs from the assembly reference.")
    target = artifact_path(request.output_prefix, "color-print.3mf")
    checksum = hashlib.sha256(payload).hexdigest()
    storage.write_bytes(target, payload, content_type="model/3mf")
    # Check the artifact consumers will read, rather than just the in-memory buffer.
    delivered = storage.read_bytes(target)
    if hashlib.sha256(delivered).hexdigest() != checksum:
        raise ValueError("Stored painted 3MF checksum verification failed.")
    return {"artifact_path": target, "delivery": {
        "units": "mm", "sha256": checksum,
        "dimensionsMm": dict(zip(("x", "y", "z"), map(float, reopened))),
        "bodyHeightMm": body_height,
        "bodyHeightSource": "measured_supplier_matched_faces",
        "referenceSha256": hashlib.sha256(reference_bytes).hexdigest(),
        **verification,
    }}
