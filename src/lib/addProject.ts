import { open } from "@tauri-apps/plugin-dialog";
import { useApp } from "../store";
import { uiEn } from "./uiLang";

/** Ask for a folder and add it as a project (the sidebar's „+“, classic list and firm list alike). */
export function useAddProject(): () => Promise<void> {
  const en = useApp((s) => uiEn(s.settings));
  const addProject = useApp((s) => s.addProject);
  return async () => {
    const dir = await open({ directory: true, multiple: false, title: en ? "Add project directory" : "Projektordner hinzufügen" });
    if (typeof dir === "string") await addProject(dir);
  };
}
