import hashlib
import io
from pathlib import Path
import zipfile
import xml.etree.ElementTree as ET

import numpy as np
import pytest
import trimesh
from fastapi.testclient import TestClient

from app.main import app

NS = "http://schemas.microsoft.com/3dmanufacturing/core/2015/02"


def _painted_3mf(path, *, distorted=False, unit="inch", changed_body=False, body_drift=0, subdivide=False):
    # Provider delivers 100mm height, preserving a 40:20:176 reference silhouette.
    units = {"inch": 25.4, "micron": 0.001}
    base_height = 32 if changed_body else 24 - body_drift
    base = trimesh.creation.box(extents=[40, 20, base_height])
    base.apply_translation([0, 0, base_height / 2])
    body = trimesh.creation.box(extents=[24, 12, 176 - base_height])
    body.apply_translation([0, 0, base_height + (176 - base_height) / 2])
    mesh = trimesh.util.concatenate([base, body])
    if subdivide:
        mesh = mesh.subdivide()
    if distorted:
        mesh.apply_scale([45 / 40, 1, 1])
    mesh.apply_scale((100 / 176) / units[unit])
    vertices = "".join(f'<vertex x="{v[0]}" y="{v[1]}" z="{v[2]}"/>' for v in mesh.vertices)
    triangles = "".join(
        f'<triangle v1="{f[0]}" v2="{f[1]}" v3="{f[2]}" pid="5" p1="0" p2="1" p3="0" paint_color="{i}"/>'
        for i, f in enumerate(mesh.faces)
    )
    xml = f'''<model xmlns="{NS}" unit="{unit}" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02">
      <resources><m:colorgroup id="5"><m:color color="#FF0000FF"/><m:color color="#00FF00FF"/></m:colorgroup>
      <object id="1" type="model"><mesh><vertices>{vertices}</vertices><triangles>{triangles}</triangles></mesh></object>
      <object id="2" type="model"><components><component objectid="1" transform="-1 0 0 0 -1 0 0 0 1 2 3 4"/></components></object></resources>
      <build><item objectid="2" transform="-1 0 0 0 -1 0 0 0 1 10 20 30"/></build></model>'''
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr("3D/3dmodel.model", xml)
        archive.writestr("_rels/.rels", '''<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>''')
        archive.writestr("Metadata/painting.bin", b"unchanged painting sidecar")


def _reference(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    base = trimesh.creation.box(extents=[40, 20, 24])
    base.apply_translation([0, 0, 12])
    body = trimesh.creation.box(extents=[24, 12, 152])
    body.apply_translation([0, 0, 100])
    scene = trimesh.Scene()
    for name, mesh in [("supplier_base", base), ("supplier_body_0", body)]:
        mesh.apply_scale(.001)
        mesh.apply_transform(trimesh.transformations.rotation_matrix(-np.pi / 2, [1, 0, 0]))
        scene.add_geometry(mesh, geom_name=name)
    scene.export(path)


def _post(path, out, *, reference_path=None):
    scope = out.parent / "user-123" / "job-123"
    scope.mkdir(parents=True, exist_ok=True)
    scoped_source = scope / "provider.3mf"
    scoped_source.write_bytes(path.read_bytes())
    reference = scope / "supplier.glb"
    _reference(reference)
    return TestClient(app).post("/v1/figurine/normalize-color-print", json={
        "job_id": "job-123", "uid": "user-123", "source_3mf_path": str(scoped_source),
        "reference_glb_path": str(reference_path or reference),
        "output_prefix": str(scope / "normalized"), "reference_dimensions_mm": {"x": 40, "y": 20, "z": 176},
        "body_height_mm": 152,
    })


@pytest.mark.parametrize("unit", ["inch", "micron"])
def test_normalizes_provider_100mm_scene_preserving_painting_and_transforms(tmp_path, unit):
    source = tmp_path / "painted.3mf"
    _painted_3mf(source, unit=unit)
    response = _post(source, tmp_path / "out")
    assert response.status_code == 200, response.text
    result = response.json()
    payload = Path(result["artifact_path"]).read_bytes()
    assert result["delivery"]["units"] == "mm"
    assert result["delivery"]["dimensionsMm"] == pytest.approx({"x": 40, "y": 20, "z": 176})
    assert result["delivery"]["bodyHeightMm"] == pytest.approx(152, abs=.001)
    assert result["delivery"]["bodyHeightSource"] == "measured_supplier_matched_faces"
    assert result["delivery"]["sha256"] == hashlib.sha256(payload).hexdigest()
    with zipfile.ZipFile(io.BytesIO(payload)) as output, zipfile.ZipFile(source) as original:
        root = ET.fromstring(output.read("3D/3dmodel.model"))
        assert root.attrib["unit"] == "millimeter"
        assert output.read("Metadata/painting.bin") == original.read("Metadata/painting.bin")
        before = ET.fromstring(original.read("3D/3dmodel.model"))
        assert [e.attrib for e in root.iter(f"{{{NS}}}triangle")] == [e.attrib for e in before.iter(f"{{{NS}}}triangle")]
        assert [e.attrib for e in root.iter() if e.tag.endswith("color")] == [e.attrib for e in before.iter() if e.tag.endswith("color")]
    actual = trimesh.load(result["artifact_path"], force="scene")
    assert actual.extents == pytest.approx([40, 20, 176], abs=0.001)
    assert actual.bounds.mean(axis=0) == pytest.approx([0, 0, 88], abs=.001)


def test_rejects_changed_proportions_instead_of_stretching_axes(tmp_path):
    source = tmp_path / "distorted.3mf"
    _painted_3mf(source, distorted=True)
    response = _post(source, tmp_path / "out")
    assert response.status_code == 400
    assert "proportion" in response.json()["detail"].lower()
    assert not (tmp_path / "out" / "color-print.3mf").exists()


def test_normalizes_external_component_models_with_their_units_and_scene_scale(tmp_path):
    source = tmp_path / "external.3mf"
    _painted_3mf(source, unit="micron")
    with zipfile.ZipFile(source) as archive:
        entries = {n: archive.read(n) for n in archive.namelist()}
    # Child geometry's Z is 100mm. Parent scale (2,3,4) is compensated in
    # child coordinates, so its physical final silhouette is 40:20:176.
    child = ET.fromstring(entries["3D/3dmodel.model"])
    for vertex in child.iter(f"{{{NS}}}vertex"):
        for axis, divisor in zip(("x", "y", "z"), (2, 3, 4)):
            vertex.set(axis, str(float(vertex.get(axis)) / divisor))
    root = f'''<model xmlns="{NS}" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" unit="inch"><resources>
      <object id="7" type="model"><components><component objectid="1" p:path="/3D/Objects/body.model" transform="2 0 0 0 3 0 0 0 4 2 3 4"/></components></object>
      </resources><build><item objectid="7" transform="1 0 0 0 1 0 0 0 1 10 20 30"/></build></model>'''
    entries["3D/3dmodel.model"] = root.encode()
    entries["3D/Objects/body.model"] = ET.tostring(child)
    with zipfile.ZipFile(source, "w") as archive:
        for name, data in entries.items():
            archive.writestr(name, data)
    response = _post(source, tmp_path / "out")
    assert response.status_code == 200, response.text
    assert response.json()["delivery"]["dimensionsMm"] == pytest.approx({"x": 40, "y": 20, "z": 176})


def test_rejects_non_zip_return(tmp_path):
    source = tmp_path / "invalid.3mf"
    source.write_bytes(b"provider error page")
    assert _post(source, tmp_path / "out").status_code == 400


def test_rejects_changed_body_base_proportions_even_with_identical_overall_bounds(tmp_path):
    source = tmp_path / "changed-body.3mf"
    _painted_3mf(source, changed_body=True)
    response = _post(source, tmp_path / "out")
    assert response.status_code == 400
    assert "geometry" in response.json()["detail"].lower()


def test_rejects_cross_job_reference_before_reading_it(tmp_path):
    source = tmp_path / "painted.3mf"
    _painted_3mf(source)
    response = _post(source, tmp_path / "out", reference_path=tmp_path / "other-user" / "other-job" / "supplier.glb")
    assert response.status_code == 400
    assert "scope" in response.json()["detail"].lower()


def test_reports_measured_body_height_from_painted_faces_within_tolerance(tmp_path):
    source = tmp_path / "painted.3mf"
    _painted_3mf(source, body_drift=.02)
    response = _post(source, tmp_path / "out")
    assert response.status_code == 200, response.text
    assert response.json()["delivery"]["bodyHeightMm"] == pytest.approx(152.02, abs=.001)


def test_rejects_body_height_drift_above_point_zero_five_mm(tmp_path):
    source = tmp_path / "painted.3mf"
    _painted_3mf(source, body_drift=.1)
    response = _post(source, tmp_path / "out")
    assert response.status_code == 400
    assert "body" in response.json()["detail"].lower()


def test_accepts_painted_triangle_subdivision_with_proven_same_surface(tmp_path):
    source = tmp_path / "painted.3mf"
    _painted_3mf(source, subdivide=True)
    response = _post(source, tmp_path / "out")
    assert response.status_code == 200, response.text
    assert response.json()["delivery"]["bodyHeightMm"] == pytest.approx(152, abs=.001)
    assert response.json()["delivery"]["geometryVerification"] == "symmetric_adaptive_surface_bound_0.25mm"


def test_triangle_proof_accepts_winding_reindexing_and_duplicate_faces():
    from app.figurine_color_print import _match_triangles

    reference = np.array([[[0, 0, 0], [1, 0, 0], [0, 1, 0]],
                          [[0, 0, 0], [1, 0, 0], [0, 1, 0]],
                          [[0, 0, 1], [1, 0, 1], [0, 1, 1]]], dtype=float)
    actual = reference[[2, 0, 1]][:, [2, 1, 0], :]
    mapping = _match_triangles(actual, reference)
    assert sorted(mapping.tolist()) == [0, 1, 2]
    assert mapping[0] == 2


def test_surface_proof_rejects_when_work_budget_cannot_prove_geometry(monkeypatch):
    import app.figurine_color_print as color_print

    mesh = trimesh.creation.box()
    monkeypatch.setattr(color_print, "SURFACE_PROOF_MAX_TRIANGLES", 1)
    with pytest.raises(ValueError, match="budget"):
        color_print._directed_surface_proof(mesh.triangles, mesh)
