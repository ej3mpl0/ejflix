import { useState } from "react";

/**
 * Renders a title's clearlogo image, trying candidate URLs in order and falling back
 * cleanly to the text `<h1>` heading if no logo is available or the image fails to load.
 */
export function TitleLogo({
  name,
  urls,
  imgClassName,
  headingClassName,
}: {
  name: string;
  urls: Array<string | null | undefined>;
  imgClassName: string;
  headingClassName: string;
}) {
  const [failed, setFailed] = useState<string[]>([]);
  const candidates = urls.filter((url, i, all): url is string => Boolean(url) && all.indexOf(url) === i);
  const src = candidates.find((url) => !failed.includes(url)) ?? null;

  if (src) {
    return (
      <img
        src={src}
        alt={name}
        className={imgClassName}
        onError={() => setFailed((prev) => (prev.includes(src) ? prev : [...prev, src]))}
      />
    );
  }
  return <h1 className={headingClassName}>{name}</h1>;
}
