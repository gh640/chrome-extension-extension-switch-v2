import { useEffect, useRef, useState } from "react";

import { getExtensions, getIconUrl, getNameDisplay, switchExtension } from "../utils.js";

const NAME_MAX_SIZE = 30;
const LOAD_ERROR = "Could not load the extension list.";

export default function App() {
  const [searchWords, setSearchWords] = useState("");
  const [extensions, setExtensions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState("");
  const switchInProgress = useRef(false);

  useEffect(() => {
    let active = true;

    getExtensions()
      .then((result) => {
        if (active) setExtensions(result);
      })
      .catch(() => {
        if (active) setError(LOAD_ERROR);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function handleClick(extension) {
    if (switchInProgress.current) return;

    switchInProgress.current = true;
    setSwitching(true);
    setError("");

    try {
      await switchExtension(extension);
      setExtensions((current) =>
        current.map((item) =>
          item.id === extension.id ? { ...item, enabled: !extension.enabled } : item
        )
      );

      try {
        setExtensions(await getExtensions());
      } catch {
        setError("The extension was switched, but the list could not be refreshed.");
      }
    } catch {
      setError(`Could not switch "${extension.name}".`);
    } finally {
      switchInProgress.current = false;
      setSwitching(false);
    }
  }

  const visibleExtensions = extensions.filter(
    (extension) =>
      extension.name.toLowerCase().includes(searchWords) ||
      extension.description.toLowerCase().includes(searchWords)
  );

  return (
    <div>
      <section className="section">
        <input
          type="text"
          placeholder="Search"
          className="search"
          onChange={(event) => setSearchWords(event.target.value.toLocaleLowerCase())}
        />
      </section>

      {loading && <p role="status">Loading extensions…</p>}
      {error && <p role="alert">{error}</p>}

      <section className="section" aria-labelledby="enabled-heading">
        <h1 className="heading" id="enabled-heading">Enabled</h1>
        <div className="extensions extensions-enabled">
          {visibleExtensions.filter((extension) => extension.enabled).map(renderItem)}
        </div>
      </section>

      <section className="section" aria-labelledby="disabled-heading">
        <h1 className="heading" id="disabled-heading">Disabled</h1>
        <div className="extensions extensions-disabled">
          {visibleExtensions.filter((extension) => !extension.enabled).map(renderItem)}
        </div>
      </section>
    </div>
  );

  function renderItem(extension) {
    return (
      <Item
        key={extension.id}
        extension={extension}
        disabled={switching}
        onClick={() => handleClick(extension)}
      />
    );
  }
}

function Item({ extension, disabled, onClick }) {
  const url = getIconUrl(extension);
  const name = getNameDisplay(extension, NAME_MAX_SIZE);

  return (
    <button type="button" onClick={onClick} disabled={disabled} className="extension">
      {url && (
        <img src={url} alt="" width="14" height="14" className="extension-image" />
      )}
      <span className="extension-name">{name}</span>
    </button>
  );
}
