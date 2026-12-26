const EXCLUDED_EXTENSIONS_KEY = "extensionsExcluded";

// Read lastError inside the callback, where Chrome makes it available.
function callChrome(invoke) {
  return new Promise((resolve, reject) => {
    invoke((result) => {
      const error = chrome.runtime.lastError;

      if (error) {
        reject(new Error(error.message));
      } else {
        resolve(result);
      }
    });
  });
}

export async function getExtensions() {
  const [extensions, excludedIds] = await Promise.all([
    getAllExtensions(),
    getExcludedExtensionIds(),
  ]);

  return extensions.filter((extension) => !excludedIds.includes(extension.id));
}

export async function getAllExtensions() {
  const apps = await callChrome((callback) => chrome.management.getAll(callback));

  return apps
    .filter((app) => app.type === "extension" && app.id !== chrome.runtime.id)
    .sort(compareName);
}

function compareName(a, b) {
  if (a.name < b.name) return -1;
  if (a.name > b.name) return 1;
  return 0;
}

export async function getExcludedExtensionIds() {
  const result = await callChrome((callback) =>
    chrome.storage.sync.get(EXCLUDED_EXTENSIONS_KEY, callback)
  );
  return result[EXCLUDED_EXTENSIONS_KEY] || [];
}

export function watchExcludedExtensionIds(onChange) {
  function handleChange(changes, areaName) {
    const change = changes[EXCLUDED_EXTENSIONS_KEY];
    if (areaName === "sync" && change) onChange(change.newValue ?? []);
  }

  chrome.storage.onChanged.addListener(handleChange);
  return () => chrome.storage.onChanged.removeListener(handleChange);
}

export function switchExtension(extension) {
  return callChrome((callback) =>
    chrome.management.setEnabled(extension.id, !extension.enabled, callback)
  );
}

export function setExcludedStatus(id, excluded) {
  // Serialize read-modify-write operations across options tabs in this profile.
  return navigator.locks.request(EXCLUDED_EXTENSIONS_KEY, async () => {
    const excludedIds = await getExcludedExtensionIds();
    if (excludedIds.includes(id) === excluded) return;

    const nextExcludedIds = excluded
      ? [...excludedIds, id]
      : excludedIds.filter((excludedId) => excludedId !== id);

    await callChrome((callback) =>
      chrome.storage.sync.set({ [EXCLUDED_EXTENSIONS_KEY]: nextExcludedIds }, callback)
    );
  });
}

export function getIconUrl(extension) {
  const { icons } = extension;
  return Array.isArray(icons) ? (icons[icons.length - 1]?.url ?? null) : null;
}

export function getNameDisplay(extension, max) {
  const { name } = extension;
  return name.length > max ? name.slice(0, max) + "..." : name;
}
