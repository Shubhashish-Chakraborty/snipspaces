/**
 * Renders the current dialog request with a native <dialog> (focus trap, Escape and top layer
 * come from the browser, and nothing injects <style> elements, which keeps the CSP simple).
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { composeDescription } from '@snipspaces/shared/description';
import { validateFilename } from '@/lib/sync/engine';
import { useDialogs, type DialogRequest } from '@/stores/dialogs';
import { VISIBILITY_COPY } from '../ui/visibility';
import { PlaceFields } from './PlaceFields';
import { inputClass } from './styles';

const buttonBase = 'h-7 px-3 text-[13px] focus-visible:outline-offset-2';
const primary = `${buttonBase} bg-button text-button-fg hover:bg-button-hover disabled:opacity-50`;
const danger = `${buttonBase} bg-[#c72e0f] text-white hover:bg-[#a52508]`;
const secondary = `${buttonBase} border border-input-border bg-input text-input-fg hover:bg-list-hover`;

interface ModalProps {
  title: string;
  onCancel: () => void;
  onSubmit: () => void;
  children: ReactNode;
  footer: ReactNode;
  width?: string;
}

function Modal({ title, onCancel, onSubmit, children, footer, width = 'w-[440px]' }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    // Without this the browser focuses the first control, which may be the risky button.
    dialog?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      className={`${width} m-auto max-h-[85vh] max-w-[90vw] overflow-auto border border-menu-border bg-menu p-0 text-menu-fg shadow-xl backdrop:bg-scrim`}
    >
      <form
        method="dialog"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <h2 id={titleId} className="px-4 pt-3 pb-2 text-[13px] font-semibold">
          {title}
        </h2>
        <div className="space-y-3 px-4 pb-3">{children}</div>
        <div className="flex justify-end gap-2 border-t border-menu-border px-4 py-2.5">
          {footer}
        </div>
      </form>
    </dialog>
  );
}

function CreateGistDialog({
  request,
}: {
  request: Extract<DialogRequest, { kind: 'create-gist' }>;
}) {
  const close = useDialogs((s) => s.close);
  const [folder, setFolder] = useState('');
  const [text, setText] = useState('');
  const [filename, setFilename] = useState('');
  const [isPublic, setPublic] = useState(false);
  const [confirmedPublic, setConfirmedPublic] = useState(false);
  const [touched, setTouched] = useState(false);
  const error = validateFilename(filename, []);
  const ids = {
    filename: useId(),
    error: useId(),
    confirm: useId(),
  };

  const cancel = () => {
    close();
    request.resolve(null);
  };
  return (
    <Modal
      title="New Gist"
      onCancel={cancel}
      onSubmit={() => {
        setTouched(true);
        if (error || (isPublic && !confirmedPublic)) return;
        close();
        const description = composeDescription(folder, text);
        request.resolve({ description, filename, public: isPublic });
      }}
      footer={
        <>
          <button type="button" className={secondary} onClick={cancel}>
            Cancel
          </button>
          <button type="submit" className={primary} disabled={isPublic && !confirmedPublic}>
            Create
          </button>
        </>
      }
    >
      <PlaceFields
        folder={folder}
        onFolder={setFolder}
        text={text}
        onText={setText}
        folders={request.folders}
      />
      <div>
        <label htmlFor={ids.filename} className="mb-1 block">
          First file name
        </label>
        <input
          id={ids.filename}
          className={inputClass}
          value={filename}
          placeholder="notes.md"
          required
          aria-invalid={touched && error !== null}
          aria-describedby={touched && error ? ids.error : undefined}
          onChange={(e) => setFilename(e.target.value)}
          onBlur={() => setTouched(true)}
        />
        {touched && error && (
          <p id={ids.error} role="alert" className="mt-1 text-xs text-error">
            {error}
          </p>
        )}
      </div>
      <fieldset>
        <legend className="mb-1">Visibility (cannot be changed later)</legend>
        <label className="flex items-start gap-2 py-1">
          <input
            type="radio"
            name="visibility"
            checked={!isPublic}
            onChange={() => setPublic(false)}
            className="mt-0.5"
          />
          <span>
            <strong>{VISIBILITY_COPY.secret.label}</strong>
            <span className="block text-xs text-muted">{VISIBILITY_COPY.secret.description}</span>
          </span>
        </label>
        <label className="flex items-start gap-2 py-1">
          <input
            type="radio"
            name="visibility"
            checked={isPublic}
            onChange={() => {
              setPublic(true);
              setConfirmedPublic(false);
            }}
            className="mt-0.5"
          />
          <span>
            <strong>{VISIBILITY_COPY.public.label}</strong>
            <span className="block text-xs text-muted">{VISIBILITY_COPY.public.description}</span>
          </span>
        </label>
        {isPublic && (
          <label
            htmlFor={ids.confirm}
            className="mt-1 flex items-start gap-2 border border-warning px-2 py-1.5 text-warning"
          >
            <input
              id={ids.confirm}
              type="checkbox"
              checked={confirmedPublic}
              onChange={(e) => setConfirmedPublic(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              I understand this gist will be visible to everyone and indexed by search engines.
            </span>
          </label>
        )}
      </fieldset>
    </Modal>
  );
}

function DescribeDialog({ request }: { request: Extract<DialogRequest, { kind: 'describe' }> }) {
  const close = useDialogs((s) => s.close);
  const [folder, setFolder] = useState(request.folder);
  const [text, setText] = useState(request.text);
  const cancel = () => {
    close();
    request.resolve(null);
  };
  return (
    <Modal
      title="Edit Folder and Description"
      onCancel={cancel}
      onSubmit={() => {
        close();
        request.resolve({ folder, text });
      }}
      footer={
        <>
          <button type="button" className={secondary} onClick={cancel}>
            Cancel
          </button>
          <button type="submit" className={primary}>
            Save
          </button>
        </>
      }
    >
      <PlaceFields
        folder={folder}
        onFolder={setFolder}
        text={text}
        onText={setText}
        folders={request.folders}
      />
    </Modal>
  );
}

function PromptDialog({ request }: { request: Extract<DialogRequest, { kind: 'prompt' }> }) {
  const close = useDialogs((s) => s.close);
  const [value, setValue] = useState(request.initial);
  const [touched, setTouched] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const errorId = useId();
  const error = request.validate?.(value) ?? null;

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    const [start, end] = request.selection ?? [0, request.initial.length];
    input.setSelectionRange(start, end);
  }, [request]);

  const cancel = () => {
    close();
    request.resolve(null);
  };
  return (
    <Modal
      title={request.title}
      onCancel={cancel}
      onSubmit={() => {
        setTouched(true);
        if (error) return;
        close();
        request.resolve(value);
      }}
      footer={
        <>
          <button type="button" className={secondary} onClick={cancel}>
            Cancel
          </button>
          <button type="submit" className={primary}>
            {request.confirmLabel}
          </button>
        </>
      }
    >
      <label htmlFor={inputId} className="mb-1 block">
        {request.label}
      </label>
      <input
        ref={inputRef}
        id={inputId}
        list={request.suggestions?.length ? `${inputId}-options` : undefined}
        className={inputClass}
        value={value}
        aria-invalid={touched && error !== null}
        aria-describedby={touched && error ? errorId : undefined}
        onChange={(e) => {
          setValue(e.target.value);
          setTouched(true);
        }}
      />
      {request.suggestions && (
        <datalist id={`${inputId}-options`}>
          {request.suggestions.map((option) => (
            <option key={option} value={option} />
          ))}
        </datalist>
      )}
      {touched && error && (
        <p id={errorId} role="alert" className="text-xs text-error">
          {error}
        </p>
      )}
    </Modal>
  );
}

function ConfirmDialog({ request }: { request: Extract<DialogRequest, { kind: 'confirm' }> }) {
  const close = useDialogs((s) => s.close);
  const [acknowledged, setAcknowledged] = useState(false);
  const blocked = request.acknowledge !== undefined && !acknowledged;
  const answer = (value: boolean) => {
    close();
    request.resolve(value);
  };
  return (
    <Modal
      title={request.title}
      onCancel={() => answer(false)}
      onSubmit={() => {
        if (!blocked) answer(true);
      }}
      footer={
        <>
          <button
            type="button"
            className={secondary}
            onClick={() => answer(false)}
            data-autofocus={request.danger ? true : undefined}
          >
            Cancel
          </button>
          <button type="submit" className={request.danger ? danger : primary} disabled={blocked}>
            {request.confirmLabel}
          </button>
        </>
      }
    >
      <p>{request.message}</p>
      {request.details !== undefined && (
        <ul className="max-h-40 overflow-auto border border-input-border px-2 py-1 font-mono text-xs">
          {request.details.map((detail, i) => (
            <li key={i}>{detail}</li>
          ))}
        </ul>
      )}
      {request.acknowledge !== undefined && (
        <label className="flex items-start gap-2 border border-warning px-2 py-1.5 text-warning">
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(e) => setAcknowledged(e.target.checked)}
            className="mt-0.5"
          />
          <span>{request.acknowledge}</span>
        </label>
      )}
    </Modal>
  );
}

function SecretsDialog({ request }: { request: Extract<DialogRequest, { kind: 'secrets' }> }) {
  const close = useDialogs((s) => s.close);
  const [acknowledged, setAcknowledged] = useState(false);
  const blocked = request.isPublic && !acknowledged;
  const answer = (value: boolean) => {
    close();
    request.resolve(value);
  };
  return (
    <Modal
      title="Possible secret in this gist"
      width="w-[540px]"
      onCancel={() => answer(false)}
      // Enter must never publish a secret: submitting the form means Cancel.
      onSubmit={() => answer(false)}
      footer={
        <>
          <button type="button" className={danger} disabled={blocked} onClick={() => answer(true)}>
            Save Anyway
          </button>
          <button type="submit" className={primary} data-autofocus>
            Cancel
          </button>
        </>
      }
    >
      <p>
        “{request.gistTitle}” looks like it contains {request.findings.length === 1 ? 'a' : ''}{' '}
        {request.findings.length === 1 ? 'secret' : 'secrets'}. Nothing has been sent to GitHub yet.
      </p>
      <ul className="max-h-48 overflow-auto border border-menu-border" aria-label="Findings">
        {request.findings.map((finding) => (
          <li key={`${finding.filename}:${finding.line}:${finding.hash}`} className="px-2 py-1">
            <strong>{finding.label}</strong>{' '}
            <span className="text-muted">
              {finding.filename}, line {finding.line} (<code>{finding.preview}</code>)
              {finding.confidence === 'low' ? ', may be a false alarm' : ''}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-muted">
        GitHub scans secret gists too and treats leaked keys as public. Every save stays in the
        gist’s history, even if you remove the secret later.
      </p>
      {request.isPublic && (
        <label className="flex items-start gap-2 border border-warning px-2 py-1.5 text-warning">
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(e) => setAcknowledged(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            This gist is <strong>public</strong>: anyone can find it. I understand the secret will
            be exposed.
          </span>
        </label>
      )}
    </Modal>
  );
}

export function DialogHost() {
  const current = useDialogs((s) => s.current);
  if (!current) return null;
  switch (current.kind) {
    case 'create-gist':
      return <CreateGistDialog request={current} />;
    case 'describe':
      return <DescribeDialog request={current} />;
    case 'prompt':
      return <PromptDialog key={current.title + current.initial} request={current} />;
    case 'confirm':
      return <ConfirmDialog request={current} />;
    case 'secrets':
      return <SecretsDialog request={current} />;
  }
}
