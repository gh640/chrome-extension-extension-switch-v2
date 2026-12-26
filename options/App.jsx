import { useEffect, useRef, useState } from "react";

import {
  getAllExtensions,
  getExcludedExtensionIds,
  getIconUrl,
  switchExcludedStatus,
} from "../utils.js";

export default function App() {
  const [extensions, setExtensions] = useState([]);
  const [excludedIds, setExcludedIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const saveInProgress = useRef(false);

  useEffect(() => {
    let active = true;

    Promise.all([getAllExtensions(), getExcludedExtensionIds()])
      .then(([extensions, excludedIds]) => {
        if (active) {
          setExtensions(extensions);
          setExcludedIds(excludedIds);
        }
      })
      .catch(() => {
        if (active) setError("Could not load extensions or their exclusion settings.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function handleChange(extension) {
    if (saveInProgress.current) return;

    saveInProgress.current = true;
    setSaving(true);
    setError("");

    try {
      setExcludedIds(await switchExcludedStatus(extension.id, excludedIds));
    } catch {
      setError(`Could not save the exclusion setting for "${extension.name}".`);
    } finally {
      saveInProgress.current = false;
      setSaving(false);
    }
  }

  return (
    <div>
      <h1 className="heading">Excluded extensions</h1>
      <p className="description">
        Extensions checked here are excluded from the list of switches.
      </p>
      {loading && <p role="status">Loading extensions…</p>}
      {error && <p role="alert">{error}</p>}
      <div className="extensions">
        {extensions.map((extension) => (
          <Item
            key={extension.id}
            extension={extension}
            excluded={excludedIds.includes(extension.id)}
            disabled={saving}
            onChange={() => handleChange(extension)}
          />
        ))}
      </div>
    </div>
  );
}

function Item({ extension, excluded, disabled, onChange }) {
  const url = getIconUrl(extension);

  return (
    <label className="extension">
      <input type="checkbox" checked={excluded} disabled={disabled} onChange={onChange} />
      {url && (
        <img src={url} alt="" width="14" height="14" className="extension-image" />
      )}
      <span>{extension.name}</span>
    </label>
  );
}
