import { useEffect, useRef, useState } from "react";

import {
  getAllExtensions,
  getExcludedExtensionIds,
  getIconUrl,
  setExcludedStatus,
  watchExcludedExtensionIds,
} from "../utils.js";

const LOAD_ERROR = "Could not load extensions or their exclusion settings.";

export default function App() {
  const [extensions, setExtensions] = useState([]);
  const [excludedIds, setExcludedIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const saveInProgress = useRef(false);

  useEffect(() => {
    let active = true;
    let receivedChange = false;
    const stopWatching = watchExcludedExtensionIds((ids) => {
      receivedChange = true;
      setExcludedIds(ids);
    });

    Promise.all([getAllExtensions(), getExcludedExtensionIds()])
      .then(([extensions, excludedIds]) => {
        if (active) {
          setExtensions(extensions);
          if (!receivedChange) setExcludedIds(excludedIds);
        }
      })
      .catch(() => {
        if (active) setError(LOAD_ERROR);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      stopWatching();
    };
  }, []);

  async function handleChange(extension, excluded) {
    if (saveInProgress.current) return;

    saveInProgress.current = true;
    setSaving(true);
    setError("");

    try {
      await setExcludedStatus(extension.id, excluded);
      try {
        setExtensions(await getAllExtensions());
      } catch {
        setError("The exclusion setting was saved, but the extension list could not be refreshed.");
      }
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
            onChange={(event) => handleChange(extension, event.target.checked)}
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
