import { useState } from "react";
import { api } from "../../../api";
import { Button, ViewFile } from "../../ui/Common";
import { DateField } from "../../ui/DatePicker";
import { Drawer } from "../../ui/Overlay";

const LEG_LABEL = { preauth: "pre-auth", claim: "claim" };
const NO_INPUT = ["group", "display"];
const LEGAL_DETAIL = /incident|\bFIR\b/i;
const MEDICO_LEGAL = /medico\s*-?\s*legal/i;
const MAX_FILE_BYTES = 2 * 1024 * 1024;

const readFile = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const match = /^data:([^;]*);base64,(.*)$/.exec(String(reader.result));
      if (!match) return reject(new Error(`Could not read ${file.name}.`));
      resolve({ title: file.name, content_type: match[1] || file.type || "application/pdf", data: match[2] });
    };
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });

function DropZone({ id, file, loadFile, disabled, onFile }) {
  const [over, setOver] = useState(false);
  return (
    <div className="pf-attach">
      {file && (
        <div className="pf-attached">
          <span>{file.title}</span>
          <ViewFile key={file.data ? "picked" : "saved"} file={file} load={loadFile} />
        </div>
      )}
      {!disabled && (
        <label
          htmlFor={id}
          className={`pf-drop${over ? " is-over" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            onFile(e.dataTransfer.files?.[0]);
          }}
        >
          <strong>{file ? "Drop another file to replace it, or browse" : "Drop the file here or browse"}</strong>
          <span>PDF, JPG or PNG, up to 2 MB</span>
          <input id={id} className="pf-file-input" type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => onFile(e.target.files?.[0])} />
        </label>
      )}
    </div>
  );
}

function Question({ item, number, value, file, loadFile, disabled, missing, required, onChange, onFile }) {
  const id = `pf-${item.linkId}`;
  if (item.type === "group") return <div className="pf-group" style={{ marginLeft: `${(item.depth || 0) * 16}px` }}>{item.text}</div>;
  if (item.type === "display") return <div className="pf-display" style={{ marginLeft: `${(item.depth || 0) * 16}px` }}>{item.text}</div>;
  let input;
  if (item.type === "attachment") {
    input = <DropZone id={id} file={file} loadFile={loadFile} disabled={disabled} onFile={onFile} />;
  } else if (item.type === "boolean" || (item.options?.length && item.options.length <= 3 && item.options.every((o) => String(o).length <= 24))) {
    const choices = item.type === "boolean" ? [["yes", "Yes"], ["no", "No"]] : item.options.map((o) => [o, o]);
    input = (
      <div className="pf-choice" role="radiogroup" aria-labelledby={`${id}-label`}>
        {choices.map(([v, text]) => (
          <button key={v} type="button" role="radio" aria-checked={value === v} className={`pf-choice-btn${value === v ? " is-on" : ""}`} disabled={disabled} onClick={() => onChange(value === v ? "" : v)}>
            {text}
          </button>
        ))}
      </div>
    );
  } else if (item.options?.length) {
    input = (
      <select id={id} className="cv-ctl" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose</option>
        {item.options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  } else if (item.type === "date" || item.type === "dateTime") {
    input = <DateField id={id} label={item.text} time={item.type === "dateTime"} value={value} disabled={disabled} onChange={onChange} />;
  } else {
    const type = { time: "time", integer: "number", decimal: "number", quantity: "number" }[item.type];
    input =
      item.type === "text" ? (
        <textarea id={id} className="cv-ctl" rows={3} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input id={id} className="cv-ctl" type={type || "text"} step={item.type === "integer" ? 1 : "any"} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
      );
  }
  return (
    <div className={`pf-question${missing ? " is-missing" : ""}`} data-link={item.linkId}>
      <label htmlFor={id} id={`${id}-label`} className="pf-label">
        <span className="pf-num">{number}</span>
        <span>{item.text || item.linkId}</span>
        {required && <span className="pf-req">Required</span>}
      </label>
      {input}
      {item.initial && !value && item.type !== "attachment" && <div className="pf-hint">The payer's default: {item.initial}</div>}
      {item.suggested && value === item.suggested && <div className="pf-hint">Filled from {item.suggested_source}. Check it before saving.</div>}
    </div>
  );
}

export default function FormEditor({ caseId, stage, form, readOnly, lockedBy, onClose, onSaved }) {
  const [values, setValues] = useState(() => Object.fromEntries(form.items.map((it) => [it.linkId, it.answer ?? it.suggested ?? ""])));
  const [files, setFiles] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [warnedClose, setWarnedClose] = useState(false);
  const [askedRequired, setAskedRequired] = useState(false);

  const pickFile = async (linkId, file) => {
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setError(`${file.name} is over 2 MB; the payer takes 2 MB a document at most.`);
      return;
    }
    try {
      const read = await readFile(file);
      setFiles((prev) => ({ ...prev, [linkId]: read }));
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  };

  const save = async () => {
    if (requiredLeft.length > 0 && !askedRequired) {
      setAskedRequired(true);
      document.querySelector(`.pf-question[data-link="${requiredLeft[0].linkId}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const answers = form.items
        .filter((it) => !NO_INPUT.includes(it.type))
        .map((it) => (it.type === "attachment" ? { link_id: it.linkId, attachment: files[it.linkId] } : { link_id: it.linkId, answer: shown.includes(it) ? (values[it.linkId] ?? "") : "" }))
        .filter((a) => a.attachment !== undefined || "answer" in a);
      const saved = await api.savePayerForm(caseId, { stage, form_url: form.url, answers });
      onSaved(saved);
    } catch (err) {
      setError(err.message || "Could not save the answers.");
    } finally {
      setSaving(false);
    }
  };

  const legal = form.items.find((it) => MEDICO_LEGAL.test(it.text || ""));
  const legalCase = !legal || String(values[legal.linkId] ?? "").trim().toLowerCase() === "yes";
  const shown = form.items.filter((it) => legalCase || it === legal || !LEGAL_DETAIL.test(it.text || ""));
  const asked = shown.filter((it) => !NO_INPUT.includes(it.type));
  const answered = asked.filter((it) => (it.type === "attachment" ? files[it.linkId] || it.file : String(values[it.linkId] ?? "").trim())).length;
  const numbers = Object.fromEntries(asked.map((it, i) => [it.linkId, i + 1]));
  const filled = (it) => (it.type === "attachment" ? !!(files[it.linkId] || it.file) : String(values[it.linkId] ?? "").trim() !== "");
  const isRequired = (it) => it.required;
  const requiredLeft = form.consent ? [] : asked.filter((it) => isRequired(it) && !filled(it));
  const askingRequired = askedRequired && requiredLeft.length > 0;
  const dirty = !readOnly && (Object.keys(files).length > 0 || asked.some((it) => it.type !== "attachment" && String(values[it.linkId] ?? "") !== String(it.answer ?? "")));
  const close = () => {
    if (dirty && !warnedClose) {
      setWarnedClose(true);
      return;
    }
    onClose();
  };
  const suggestedCount = form.items.filter((it) => it.suggested && values[it.linkId] === it.suggested).length;

  return (
    <Drawer
      open
      onClose={close}
      width={720}
      title={form.title || "Payer form"}
      subtitle={form.consent ? "The scheme's consent form for this leg" : `Answered for the ${LEG_LABEL[stage]}`}
      footer={
        !readOnly && (
          <>
            <span className="pf-count">{answered} of {asked.length} answered{dirty ? " · not saved" : ""}</span>
            <Button write variant="primary" onClick={save} disabled={saving}>
              {saving ? "Saving…" : askingRequired ? "Save anyway" : "Save answers"}
            </Button>
          </>
        )
      }
    >
      {readOnly && (
        <div className="ep-notice">
          {lockedBy === "account" ? "This account can view only." : "The claim has gone to the payer, so the pre-auth's forms are read only."}
        </div>
      )}
      {form.consent && (
        <div className="ep-notice">
          Upload the signed declaration. Blank answers use the payer's default.
        </div>
      )}
      {!readOnly && suggestedCount > 0 && (
        <div className="ep-notice">
          {suggestedCount === 1 ? "1 answer is" : `${suggestedCount} answers are`} filled in for you. Check, then save to keep.
        </div>
      )}
      {warnedClose && dirty && <div className="ep-notice is-bad">Answers not saved. Save, or close again to drop them.</div>}
      {error && <div className="ep-notice is-bad">{error}</div>}
      {askingRequired && (
        <div className="ep-notice is-bad">
          {requiredLeft.length === 1 ? "1 required answer is blank" : `${requiredLeft.length} required answers are blank`}: {requiredLeft.map((it) => it.text || it.linkId).join(", ")}. Fill {requiredLeft.length === 1 ? "it" : "them"}, or save anyway; the payer needs {requiredLeft.length === 1 ? "it" : "them"} before the request can be sent.
        </div>
      )}
      <div className="pf-form">
      {shown.map((it) => (
        <Question
          key={it.linkId}
          item={it}
          number={numbers[it.linkId]}
          value={values[it.linkId] ?? ""}
          file={files[it.linkId] || it.file}
          loadFile={it.file ? () => api.getCaseFile(caseId, { stage, form_url: form.url, link_id: it.linkId }) : undefined}
          disabled={readOnly}
          missing={askingRequired && requiredLeft.some((r) => r.linkId === it.linkId)}
          required={isRequired(it)}
          onChange={(v) => setValues((prev) => ({ ...prev, [it.linkId]: v }))}
          onFile={(f) => pickFile(it.linkId, f)}
        />
      ))}
      </div>
    </Drawer>
  );
}
