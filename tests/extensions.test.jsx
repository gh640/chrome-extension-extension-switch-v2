// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import Options from "../options/App.jsx";
import Popup from "../popup/App.jsx";
import { getIconUrl, switchExcludedStatus } from "../utils.js";

let apps;
let storedIds;
let runtime;
let management;
let storage;

beforeEach(() => {
  apps = [
    { id: "other", name: "Other", type: "extension", enabled: false, description: "" },
    { id: "alpha", name: "Alpha", type: "extension", enabled: true, description: "" },
    { id: "self", name: "Extension Switch", type: "extension", enabled: true },
    { id: "theme", name: "Theme", type: "theme", enabled: true },
  ];
  storedIds = [];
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
      storedIds = [...settings.extensionsExcluded];
      callback();
    }),
  };
  vi.stubGlobal("chrome", { runtime, management, storage: { sync: storage } });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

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
  expect(storage.set).toHaveBeenCalledTimes(1);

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

  await expect(switchExcludedStatus("alpha", original)).resolves.toEqual([]);
  storage.set.mockImplementationOnce((_settings, callback) => fail(callback));
  await expect(switchExcludedStatus("other", original)).rejects.toThrow("Chrome API rejected");

  expect(original).toEqual(["alpha"]);
});
