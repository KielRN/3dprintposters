"use client";

import { useEffect, useState } from "react";

/**
 * Cinematic hero visual for the contact page. Shows the static image by
 * default; when a `video` src is provided it plays a muted, looping clip with
 * the image as the poster/fallback. Respects prefers-reduced-motion — reduced
 * motion users always get the still image, never the autoplaying video.
 */
export function HeroClip({
  image,
  video,
  caption,
  label,
}: {
  image: string;
  video?: string;
  caption?: string;
  label: string;
}) {
  const [motionOk, setMotionOk] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setMotionOk(!mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const showVideo = Boolean(video) && motionOk;

  return (
    <div className="contact-visual" role="img" aria-label={label}>
      {showVideo ? (
        <video
          autoPlay
          muted
          loop
          playsInline
          poster={image}
          aria-hidden="true"
        >
          <source src={video} type="video/mp4" />
        </video>
      ) : (
        <img
          src={image}
          alt=""
          aria-hidden="true"
          className="contact-clip-img"
        />
      )}
      {caption ? (
        <span className="contact-visual-caption">{caption}</span>
      ) : null}
    </div>
  );
}
