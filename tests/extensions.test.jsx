// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import Options from "../options/App.jsx";
import Popup from "../popup/App.jsx";
import { getIconUrl, setExcludedStatus } from "../utils.js";

let apps;
let storedIds;
let runtime;
let management;
let storage;
let storageListeners;

beforeEach(() => {
  apps = [
    { id: "other", name: "Other", type: "extension", enabled: false, description: "" },
    { id: "alpha", name: "Alpha", type: "extension", enabled: true, description: "" },
    { id: "self", name: "Extension Switch", type: "extension", enabled: true },
    { id: "theme", name: "Theme", type: "theme", enabled: true },
  ];
  storedIds = [];
  storageListeners = new Set();
  runtime = { id: "self" };
  management = {
    getAll: vi.fn((callback) => callback(apps.map((app) => ({ ...app })))),
    setEnabled: vi.fn((id, enabled, callback) => {
      apps.find((app) => app.id === id).enabled = enabled;
      callback();
    }),
  };
  storage = {
    get: vi.fn((_key, callback) => callback({ extensionsExcluded: [...storedIds] })),
    set: vi.fn((settings, callback) => {
      updateStoredIds(settings.extensionsExcluded);
      callback();
    }),
  };
  vi.stubGlobal("chrome", {
    runtime,
    management,
    storage: {
      sync: storage,
      onChanged: {
        addListener: (listener) => storageListeners.add(listener),
        removeListener: (listener) => storageListeners.delete(listener),
      },
    },
  });
  const pending = new Map();
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: {
      request: (name, task) => {
        const operation = (pending.get(name) ?? Promise.resolve()).then(task);
        pending.set(name, operation.catch(() => {}));
        return operation;
      },
    },
  });
});

afterEach(() => {
  cleanup();
  delete navigator.locks;
  vi.unstubAllGlobals();
});

function updateStoredIds(ids) {
  storedIds = [...ids];
  for (const listener of storageListeners) {
    listener({ extensionsExcluded: { newValue: [...storedIds] } }, "sync");
  }
}

function fail(callback) {
  runtime.lastError = { message: "Chrome API rejected the operation" };

  try {
    callback();
  } finally {
    delete runtime.lastError;
  }
}

function group(name) {
  return within(screen.getByRole("region", { name }));
}

test("popup lists only eligible extensions and renders an extension without icons", async () => {
  storedIds = ["other"];
  render(<Popup />);

  const alpha = await screen.findByRole("button", { name: "Alpha" });
  expect(group("Enabled").getAllByRole("button")).toEqual([alpha]);
  expect(group("Disabled").queryByRole("button")).toBeNull();
  expect(screen.getAllByRole("button")).toEqual([alpha]);
  expect(screen.queryByRole("img")).toBeNull();
});

test("uses the final icon when present and accepts an empty icon list", () => {
  expect(getIconUrl({ icons: [{ url: "small" }, { url: "large" }] })).toBe("large");
  expect(getIconUrl({ icons: [] })).toBeNull();
});

test.each([["management"], ["storage"]])("popup reports a %s error on load", async (api) => {
  if (api === "management") {
    management.getAll.mockImplementationOnce(fail);
  } else {
    storage.get.mockImplementationOnce((_key, callback) => fail(callback));
  }

  render(<Popup />);

  expect((await screen.findByRole("alert")).textContent).toBe("Could not load the extension list.");
  expect(screen.queryByRole("button")).toBeNull();
});

test("popup prevents overlapping switches and moves extensions between both groups", async () => {
  let completeSwitch;
  management.setEnabled.mockImplementationOnce((id, enabled, callback) => {
    completeSwitch = () => {
      apps.find((app) => app.id === id).enabled = enabled;
      callback();
    };
  });
  render(<Popup />);

  const alpha = await screen.findByRole("button", { name: "Alpha" });
  const other = screen.getByRole("button", { name: "Other" });
  fireEvent.click(alpha);
  expect(alpha.disabled).toBe(true);
  expect(other.disabled).toBe(true);
  fireEvent.click(alpha);
  fireEvent.click(other);
  expect(management.setEnabled).toHaveBeenCalledTimes(1);

  await act(async () => completeSwitch());
  const disabledAlpha = group("Disabled").getByRole("button", { name: "Alpha" });
  expect(disabledAlpha.disabled).toBe(false);
  fireEvent.click(disabledAlpha);
  await group("Enabled").findByRole("button", { name: "Alpha" });
  expect(management.setEnabled.mock.calls.map(([id, enabled]) => [id, enabled])).toEqual([
    ["alpha", false],
    ["alpha", true],
  ]);
});

test("popup reports a failed switch and lets the user retry", async () => {
  management.setEnabled.mockImplementationOnce((_id, _enabled, callback) => fail(callback));
  render(<Popup />);

  fireEvent.click(await screen.findByRole("button", { name: "Alpha" }));

  expect((await screen.findByRole("alert")).textContent).toBe('Could not switch "Alpha".');
  const alpha = group("Enabled").getByRole("button", { name: "Alpha" });
  expect(alpha.disabled).toBe(false);
  fireEvent.click(alpha);
  await group("Disabled").findByRole("button", { name: "Alpha" });
  expect(screen.queryByRole("alert")).toBeNull();
});

test("popup keeps the confirmed switch when reloading the list fails", async () => {
  render(<Popup />);
  const alpha = await screen.findByRole("button", { name: "Alpha" });
  management.getAll.mockImplementationOnce(fail);
  fireEvent.click(alpha);

  expect((await screen.findByRole("alert")).textContent).toBe(
    "The extension was switched, but the list could not be refreshed."
  );
  expect(group("Disabled").getByRole("button", { name: "Alpha" }).disabled).toBe(false);
});

test("options does not offer to edit settings when the saved exclusions cannot be read", async () => {
  storage.get.mockImplementationOnce((_key, callback) => fail(callback));
  render(<Options />);

  expect((await screen.findByRole("alert")).textContent).toBe(
    "Could not load extensions or their exclusion settings."
  );
  expect(screen.queryByRole("checkbox")).toBeNull();
});

test("options retains saved preferences, blocks concurrent saves, and commits only successful changes", async () => {
  storedIds = ["alpha", "uninstalled-extension"];
  let completeSave;
  storage.set.mockImplementationOnce((_settings, callback) => {
    completeSave = () => fail(callback);
  });
  render(<Options />);

  const alpha = await screen.findByRole("checkbox", { name: "Alpha" });
  const other = screen.getByRole("checkbox", { name: "Other" });
  expect(alpha.checked).toBe(true);
  expect(other.checked).toBe(false);

  fireEvent.click(other);
  expect(other.checked).toBe(false);
  expect(alpha.disabled).toBe(true);
  expect(other.disabled).toBe(true);
  fireEvent.click(alpha);
  await waitFor(() => expect(storage.set).toHaveBeenCalledTimes(1));

  await act(async () => completeSave());
  expect(screen.getByRole("alert").textContent).toBe('Could not save the exclusion setting for "Other".');
  expect(other.checked).toBe(false);
  expect(other.disabled).toBe(false);
  expect(storedIds).toEqual(["alpha", "uninstalled-extension"]);

  await act(async () => fireEvent.click(other));
  expect(other.checked).toBe(true);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(storedIds).toEqual(["alpha", "uninstalled-extension", "other"]);

  await act(async () => fireEvent.click(alpha));
  expect(alpha.checked).toBe(false);
  expect(other.checked).toBe(true);
  expect(storedIds).toEqual(["uninstalled-extension", "other"]);
});

test("saving exclusions leaves the input array intact on removal and failed addition", async () => {
  const original = Object.freeze(["alpha"]);

  storage.get.mockImplementation((_key, callback) => callback({ extensionsExcluded: original }));
  await setExcludedStatus("alpha", false);
  expect(storedIds).toEqual([]);
  storage.set.mockImplementationOnce((_settings, callback) => fail(callback));
  await expect(setExcludedStatus("other", true)).rejects.toThrow("Chrome API rejected");

  expect(original).toEqual(["alpha"]);
});

test("overlapping saves from two options pages preserve both changes", async () => {
  let completeSave;
  storage.set.mockImplementationOnce((settings, callback) => {
    completeSave = () => {
      updateStoredIds(settings.extensionsExcluded);
      callback();
    };
  });
  const first = within(render(<Options />).container);
  const second = within(render(<Options />).container);
  const alpha = await first.findByRole("checkbox", { name: "Alpha" });
  const other = await second.findByRole("checkbox", { name: "Other" });

  fireEvent.click(alpha);
  fireEvent.click(other);
  await waitFor(() => expect(storage.set).toHaveBeenCalledTimes(1));
  await act(async () => completeSave());

  expect(storedIds).toEqual(["alpha", "other"]);
  for (const view of [first, second]) {
    expect(view.getByRole("checkbox", { name: "Alpha" }).checked).toBe(true);
    expect(view.getByRole("checkbox", { name: "Other" }).checked).toBe(true);
  }
});

test("options reflects incoming exclusions and refreshes the extension list after saving", async () => {
  render(<Options />);
  const alpha = await screen.findByRole("checkbox", { name: "Alpha" });
  const other = screen.getByRole("checkbox", { name: "Other" });

  act(() => updateStoredIds(["other"]));
  expect(other.checked).toBe(true);
  apps = apps.filter((app) => app.id !== "other");
  apps.push({ id: "new", name: "New", type: "extension", enabled: true });
  await act(async () => fireEvent.click(alpha));

  expect(storedIds).toEqual(["other", "alpha"]);
  expect(screen.queryByRole("checkbox", { name: "Other" })).toBeNull();
  expect(screen.getByRole("checkbox", { name: "New" }).checked).toBe(false);
});

test("options keeps a successful exclusion when refreshing the extension list fails", async () => {
  render(<Options />);
  const alpha = await screen.findByRole("checkbox", { name: "Alpha" });
  management.getAll.mockImplementationOnce(fail);
  fireEvent.click(alpha);

  expect((await screen.findByRole("alert")).textContent).toBe(
    "The exclusion setting was saved, but the extension list could not be refreshed."
  );
  expect(alpha.checked).toBe(true);
  expect(storedIds).toEqual(["alpha"]);
});
