/** The two boxes of a gist's description: where it goes (Folder) and what it says. */
import { useId } from 'react';
import { inputClass } from './styles';

export function PlaceFields({
  folder,
  onFolder,
  text,
  onText,
  folders,
}: {
  folder: string;
  onFolder: (value: string) => void;
  text: string;
  onText: (value: string) => void;
  /** Existing folders, offered as suggestions. */
  folders: string[];
}) {
  const id = useId();
  return (
    <>
      <div>
        <label htmlFor={`${id}-folder`} className="mb-1 block">
          Folder (optional)
        </label>
        <input
          id={`${id}-folder`}
          list={`${id}-folders`}
          className={inputClass}
          value={folder}
          placeholder="Work/Infra"
          aria-describedby={`${id}-folder-hint`}
          onChange={(e) => onFolder(e.target.value)}
        />
        <datalist id={`${id}-folders`}>
          {folders.map((option) => (
            <option key={option} value={option} />
          ))}
        </datalist>
        <p id={`${id}-folder-hint`} className="mt-1 text-xs text-muted">
          Use / for folders inside folders. Empty means the top level.
        </p>
      </div>
      <div>
        <label htmlFor={`${id}-text`} className="mb-1 block">
          Description (optional)
        </label>
        <input
          id={`${id}-text`}
          className={inputClass}
          value={text}
          placeholder="What is in this gist #tag"
          aria-describedby={`${id}-text-hint`}
          onChange={(e) => onText(e.target.value)}
        />
        <p id={`${id}-text-hint`} className="mt-1 text-xs text-muted">
          Shown as you write it. Words like #ops at the end become tags.
        </p>
      </div>
    </>
  );
}
