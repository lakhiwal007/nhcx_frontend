import { useEffect, useRef, useState } from "react";
import { useInView } from "framer-motion";
import { bundleParts } from "./fhirFields";

export default function FhirParts({ type, id, side, load, onOpen }) {
  const ref = useRef(null);
  const seen = useInView(ref, { once: true });
  const [held, setHeld] = useState(null);

  useEffect(() => {
    if (!seen) return undefined;
    let live = true;
    load(type, id, side).then(
      (data) => live && setHeld({ data }),
      () => live && setHeld({ error: true }),
    );
    return () => {
      live = false;
    };
  }, [seen, load, type, id, side]);

  const bundle = held?.data?.[side]?.bundle;
  const word = !held ? "Reading the bundle…" : held.error ? "The bundle could not be read." : !bundle ? "No bundle on record." : null;
  return (
    <div ref={ref} className="tl-parts">
      {word ||
        bundleParts(bundle).map((part) => (
          <button key={part.name} type="button" className="cv-bfhir" title="Show this part of the bundle" onClick={() => onOpen({ data: held.data, side, parts: part.parts, type })}>
            {part.name} → <span className="cv-mono">{part.path}</span>
          </button>
        ))}
    </div>
  );
}
