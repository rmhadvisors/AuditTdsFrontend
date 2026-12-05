import { useEffect, useRef, useState } from "react";

const API = import.meta.env.VITE_API_URL || ""; // empty = same origin, /api proxied to FastAPI by Vite
const STORE = "audittds:last";
const MAX_MB = 1024; // must match AUDITTDS_MAX_UPLOAD_MB on the server

/* ---------------------------------------------------------------------------------------------- helpers */
const inr = (n, dec = 0) =>
  "₹" + Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: dec, maximumFractionDigits: dec });
const short = (n) => {
  const a = Math.abs(n || 0), s = n < 0 ? "−" : "";
  if (a >= 1e7) return `${s}₹${(a / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `${s}₹${(a / 1e5).toFixed(2)} L`;
  return s + inr(a);
};
const dmy = (d) => (d && d.length === 8 ? `${d.slice(6)}-${d.slice(4, 6)}-${d.slice(0, 4)}` : "");
const size = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.ceil(b / 1024)} KB`);
const pct = (r) => (r == null ? "" : `${Number(r).toFixed(r < 1 ? 2 : 0)}%`);

/* what every remark in the working means and what to do about it */
const REMARKS = [
  ["Tally = working", "ok", "The client deducted exactly the TDS that is due (within ₹1).", "Nothing."],
  ["TDS applicable", "bad", "TDS was due but nothing was deducted in Tally.",
    "Deduct now, pay with interest u/s 201(1A), include in the TDS return."],
  ["Short deduction in Tally", "bad", "TDS was deducted, but less than required.", "Recover and pay the shortfall with interest."],
  ["Lower rate", "warn", "Deducted at a reduced rate through a '@x%' TDS ledger — usually a s.197 lower deduction certificate.",
    "Get the certificate from the party and verify it; without one the shortfall is a short deduction."],
  ["Excess deduction in Tally", "warn", "More TDS was deducted than required (e.g. 194Q below ₹50 lakh, wrong divisor).",
    "No liability; confirm the base or refund the party."],
  ["Applicable but limit not crossed", "info", "The section applies but the amount is below the threshold — no TDS due.",
    "Nothing; keep an eye on later bills."],
  ["TDS entry recorded in Tally", "info", "A separate TDS journal; its amount is carried on the bill it belongs to.",
    "Nothing — information row."],
  ["Covered by TDS", "info", "The client computed TDS on payments / in one entry that covers this bill.", "Nothing — avoids double counting."],
  ["TDS ledger debited against party", "warn", "TDS was reversed (TDS ledger debited) — reduces the TDS liability.",
    "Ask the client why; reverse it if it is not a genuine challan or correction."],
];
const remarkInfo = (r) => REMARKS.find(([k]) => (r || "").startsWith(k)) || [r, "info", "", ""];

const STEPS = ["Reading Tally JSON", "Classifying ledgers", "Finding sections", "Linking TDS to bills",
  "Checking thresholds & rates", "Building Excel"];

/* ---------------------------------------------------------------------------------------------- icons */
const Icon = ({ d, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
       strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>
);
const I = {
  file: <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /><path d="M9 13h6M9 17h4" /></>,
  book: <><path d="M4 19.5V5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2.5" /><path d="M8 7h7" /></>,
  scale: <><path d="M12 3v18M5 21h14" /><path d="m5 8-3 6a3 3 0 0 0 6 0zM19 8l-3 6a3 3 0 0 0 6 0z" /><path d="M5 8h14" /></>,
  alert: <><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><path d="M12 9v4M12 17h.01" /></>,
  flag: <><path d="M4 22V4" /><path d="M4 4h12l-2 4 2 4H4" /></>,
};

/* ---------------------------------------------------------------------------------------------- pieces */
function DropBox({ step, label, hint, file, onFile, onClear, disabled, optional }) {
  const input = useRef(null);
  const [over, setOver] = useState(false);
  return (
    <div
      className={`drop ${file ? "has-file" : ""} ${over ? "over" : ""} ${disabled ? "disabled" : ""} ${optional ? "optional" : ""}`}
      role="button"
      tabIndex={0}
      aria-label={`Choose ${label}`}
      onClick={() => !disabled && input.current?.click()}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !disabled && input.current?.click()}
      onDragOver={(e) => { e.preventDefault(); if (!disabled) setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled && e.dataTransfer.files?.[0]) onFile(e.dataTransfer.files[0]); }}
    >
      <input ref={input} type="file" accept=".json,application/json" hidden
             onChange={(e) => { if (e.target.files?.[0]) onFile(e.target.files[0]); e.target.value = ""; }} />
      <div className="drop-step">{file ? "✓" : step}</div>
      {!file && <div className="drop-ico"><Icon d={I.file} size={22} /></div>}
      <div className="drop-label">{label}{optional && <span className="tag">optional</span>}</div>
      {file ? (
        <>
          <div className="drop-file" title={file.name}>{file.name}</div>
          <div className="drop-hint">{size(file.size)} · click to change</div>
          {!disabled && (
            <button className="drop-x" aria-label={`Remove ${label}`}
                    onClick={(e) => { e.stopPropagation(); onClear(); }}>×</button>
          )}
        </>
      ) : (
        <>
          <div className="drop-hint">{hint}</div>
          <div className="drop-cta">Drop file or <u>browse</u></div>
        </>
      )}
    </div>
  );
}

function Loader({ seconds }) {
  const at = Math.min(STEPS.length - 1, Math.floor(seconds / 2));
  return (
    <div className="loader" role="status" aria-live="polite">
      <div className="loader-top">
        <div className="spinner" />
        <b>{STEPS[at]}…</b>
        <span className="muted tnum">{seconds}s</span>
      </div>
      <div className="bar"><div style={{ width: `${((at + 1) / STEPS.length) * 100}%` }} /></div>
      <ol className="steps">
        {STEPS.map((s, i) => (
          <li key={s} className={i < at ? "done" : i === at ? "now" : ""}>{s}</li>
        ))}
      </ol>
      <div className="muted small">Large books (100 MB+) can take a minute or two.</div>
    </div>
  );
}

function Tile({ label, value, full, sub, tone, onClick, icon }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag className={`tile ${tone || ""} ${onClick ? "link" : ""}`} onClick={onClick} title={full}>
      <span className="tile-top">{label}{icon && <i className="tile-ico"><Icon d={icon} size={16} /></i>}</span>
      <b className="tnum">{value}</b>
      {sub && <small>{sub}</small>}
    </Tag>
  );
}

/* ---------------------------------------------------------------------------------------------- sections */
function Sections({ sections, reversals }) {
  const max = Math.max(1, ...sections.map((s) => Math.max(s.due, s.tally)));
  const tot = sections.reduce((a, s) => ({ rows: a.rows + s.rows, base: a.base + s.base, tally: a.tally + s.tally, due: a.due + s.due }),
    { rows: 0, base: 0, tally: 0, due: 0 });
  return (
    <section className="card">
      <div className="card-head">
        <h2>Section-wise</h2>
        <div className="legend"><span><i className="sw due" />TDS due</span><span><i className="sw tally" />TDS in Tally</span></div>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Section</th><th className="r">Rows</th><th className="r">Base (TDS due on)</th>
              <th className="r">TDS in Tally</th><th className="r">TDS due</th><th className="r">Difference</th><th className="barcol">Due vs Tally</th></tr>
          </thead>
          <tbody>
            {sections.map((s) => {
              const d = s.due - s.tally;
              return (
                <tr key={s.section}>
                  <td><b>{s.section}</b></td>
                  <td className="r tnum">{s.rows}</td>
                  <td className="r tnum">{inr(s.base)}</td>
                  <td className="r tnum">{inr(s.tally)}</td>
                  <td className="r tnum">{inr(s.due)}</td>
                  <td className={`r tnum ${d > 1 ? "neg" : d < -1 ? "pos" : ""}`}>{inr(d)}</td>
                  <td className="barcol">
                    <div className="hbar" aria-hidden>
                      <div className="due" style={{ width: `${(s.due / max) * 100}%` }} />
                      <div className="tally" style={{ width: `${(s.tally / max) * 100}%` }} />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td>Total</td><td className="r tnum">{tot.rows}</td><td className="r tnum">{inr(tot.base)}</td>
              <td className="r tnum">{inr(tot.tally)}</td><td className="r tnum">{inr(tot.due)}</td>
              <td className={`r tnum ${tot.due - tot.tally > 1 ? "neg" : ""}`}>{inr(tot.due - tot.tally)}</td><td className="barcol" />
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="muted small">Difference = TDS due − TDS in Tally (red = short deducted).
        {reversals > 0 && <> TDS in Tally is before reversals of <b className="tnum">{inr(reversals)}</b> (TDS ledger
          debited) — see Review points.</>}</p>
    </section>
  );
}

/* ---------------------------------------------------------------------------------------------- tabs */
function Guide({ remarks }) {
  return (
    <div className="guide">
      {REMARKS.map(([k, tone, what, todo]) => {
        const n = Object.entries(remarks).filter(([r]) => r.startsWith(k)).reduce((s, [, c]) => s + c, 0);
        return (
          <div key={k} className={`guide-item ${tone}`}>
            <div className="guide-head"><span className={`chip ${tone}`}>{k}</span><span className="muted tnum">{n} row(s)</span></div>
            <p>{what}</p>
            <p className="muted small"><b>Action:</b> {todo}</p>
          </div>
        );
      })}
    </div>
  );
}

function CheckNote({ check }) {
  const adj = check.adjustments || [];
  const adjTotal = adj.reduce((s, a) => s + a.amount, 0);
  return (
    <div className={`check ${check.ok ? "good" : "note"}`}>
      <span className="check-ico">{check.ok ? "✓" : "i"}</span>
      <div>
        {check.ok ? (
          <><b>All TDS booked in Tally is captured</b> — TDS ledgers in the books {inr(check.books, 2)} = TDS carried in the
            working {inr(check.working, 2)}.
            <span className="muted"> This confirms the working is complete — not that the deduction is correct; short
              deductions are shown below.</span></>
        ) : (
          <><b>Note:</b> TDS in the books {inr(check.books, 2)} and TDS in the working {inr(check.working, 2)} differ
            by {inr(Math.abs(check.diff), 2)}.
            <span className="muted"> Usually a TDS entry the engine couldn't tie to a party — check the TDS ledgers in Tally
              for that amount.</span></>
        )}
        {adj.length > 0 && (
          <div className="adj">
            {inr(Math.abs(adjTotal), 2)} of TDS payable was written back without a party
            ({adj.map((a) => `${a.ledger}, ${dmy(a.date)}`).join("; ")}) — not a deduction, so left out of this check.
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------- app */
export default function App() {
  const [master, setMaster] = useState(null);
  const [trans, setTrans] = useState(null);
  const [client, setClient] = useState(() => localStorage.getItem("audittds:client") || "");
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState("");
  const [data, setData] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(STORE)) || null; } catch { return null; }
  });
  const [online, setOnline] = useState(null);

  useEffect(() => {
    // any HTTP answer means the backend is up (an older server may not have /api/health yet); no answer = offline
    const ping = () => fetch(`${API}/api/health`).then((r) => setOnline(r.status < 500 || r.status === 503))
      .catch(() => setOnline(false));
    ping();
    const t = setInterval(ping, 60000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!busy) return;
    setSeconds(0);
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);

  useEffect(() => {
    try { data ? sessionStorage.setItem(STORE, JSON.stringify(data)) : sessionStorage.removeItem(STORE); } catch { /* too big */ }
  }, [data]);

  const choose = (setter) => (f) => {
    if (!f.name.toLowerCase().endsWith(".json")) { setError(`"${f.name}" is not a .json file`); return; }
    if (f.size > MAX_MB * 1048576) { setError(`"${f.name}" is ${size(f.size)} — the limit is ${MAX_MB / 1024} GB per file`); return; }
    setError("");
    setter(f);
  };

  const run = async () => {
    setBusy(true); setError(""); setData(null);
    try {
      const fd = new FormData();
      fd.append("master", master);
      fd.append("transactions", trans);
      if (client.trim()) fd.append("client", client.trim());
      const res = await fetch(`${API}/api/analyse`, { method: "POST", body: fd });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof j.detail === "string" ? j.detail
        : res.status === 413 ? "The files are too large for the server (limit 1 GB)."
        : res.status === 504 || res.status === 502 ? "The server took too long or restarted while processing. Try again; if it repeats, the server may need more memory."
        : `Server error ${res.status}`);
      setData(j);
      window.scrollTo({ top: 0 });
    } catch (e) {
      setError(e.message === "Failed to fetch"
        ? "Cannot reach the backend. Start it with start.bat (or: venv\\Scripts\\python -m uvicorn app.main:app --reload in the backend folder)."
        : e.message);
    } finally {
      setBusy(false);
    }
  };

  const reset = () => { setMaster(null); setTrans(null); setData(null); setError(""); };
  const t = data?.totals;
  const shortCount = data ? data.issues.filter((i) => i.diff > 1).length : 0;
  const highCount = data ? data.review.filter((r) => r.priority === "high").length : 0;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><img className="logo" src="/favicon.svg" alt="" /> Audit TDS</div>
        <div className="top-right">
          <div className={`status ${online === false ? "off" : online ? "on" : ""}`}>
            <span className="dot" /> {online === false ? "Backend offline" : online ? "Backend connected" : "Connecting…"}
          </div>
        </div>
      </header>

      <main className="page">
        {!data && (
          <section className="card hero">
            <div className="eyebrow">TDS audit</div>
            <h1>TDS working from Tally</h1>
            <p className="lead">Upload the Tally <b>Master</b> and <b>Transactions</b> JSON exports. Every bill is checked against
              the FY 2025-26 TDS rules — section, threshold and rate — and compared with what was deducted in Tally.</p>
            <label className="client">
              <span>Client name <em>optional · used for the Excel file name</em></span>
              <input type="text" placeholder="e.g. ABC Private Limited" value={client} disabled={busy} maxLength={80}
                     onChange={(e) => { setClient(e.target.value); localStorage.setItem("audittds:client", e.target.value); }} />
            </label>
            <div className="drops">
              <DropBox step="1" label="Master.json" hint="Ledger masters export" file={master}
                       onFile={choose(setMaster)} onClear={() => setMaster(null)} disabled={busy} />
              <DropBox step="2" label="Transactions.json" hint="Day book / vouchers export" file={trans}
                       onFile={choose(setTrans)} onClear={() => setTrans(null)} disabled={busy} />
            </div>
            {busy ? <Loader seconds={seconds} /> : (
              <div className="actions">
                <button className="primary lg" disabled={!master || !trans || online === false} onClick={run}>
                  Generate TDS working →
                </button>
                {(master || trans) && <button className="ghost" onClick={reset}>Clear</button>}
                {(!master || !trans) && <span className="muted small">Add both files to continue.</span>}
              </div>
            )}
            {error && <div className="error" role="alert"><b>Couldn't run:</b> {error}</div>}
            <div className="how">
              <div><b>Section</b><span>from TDS ledger, party history or expense nature</span></div>
              <div><b>Threshold</b><span>per payee per section for the year</span></div>
              <div><b>Rate</b><span>from PAN type of the payee</span></div>
              <div><b>Output</b><span>Excel working + review points</span></div>
            </div>
          </section>
        )}

        {data && (
          <>
            <section className="card result-head">
              <div>
                <div className="ok">✓ TDS working ready</div>
                <div className="muted meta">
                  <span>{dmy(data.period.from)} – {dmy(data.period.to)}</span>
                  <span>{data.vouchers.toLocaleString("en-IN")} vouchers</span>
                  <span>{data.rows.toLocaleString("en-IN")} rows</span>
                  <span className="mono">{data.file}</span>
                </div>
              </div>
              <div className="actions tight">
                <a className="primary" href={`${API}${data.download}`} download={data.file}>⬇ Download Excel</a>
                <button className="ghost" onClick={reset}>New analysis</button>
              </div>
            </section>

            <CheckNote check={data.check} />

            <div className="tiles">
              <Tile icon={I.book} label="TDS in Tally" value={short(t.tally)} full={inr(t.tally, 2)}
                    sub={t.reversals ? `less reversals ${inr(t.reversals)}` : "deducted by the client"} />
              <Tile icon={I.scale} label="TDS to be deducted" value={short(t.due)} full={inr(t.due, 2)} sub="as per the rules" />
              <Tile icon={I.alert} label="Short / not deducted" value={short(t.short)} full={inr(t.short, 2)} tone={t.short > 0 ? "bad" : "good"}
                    sub={t.short > 0 ? `${shortCount} entr${shortCount === 1 ? "y" : "ies"} · payable with interest` : "nothing short"} />
              <Tile icon={I.flag} label="Review points" value={data.review.length} tone={highCount ? "warn" : ""}
                    sub={highCount ? `${highCount} high priority · see Excel` : "nothing urgent"} />
            </div>
            {t.excess > 0 && (
              <p className="muted small excess-note">Excess deducted: <b className="tnum">{inr(t.excess)}</b> (no liability).</p>
            )}

            {data.sections.length > 0 && <Sections sections={data.sections} reversals={t.reversals} />}

            <section className="card">
              <div className="card-head"><h2>Remarks guide</h2>
                <span className="muted small">What each remark in the Excel means and what to do</span></div>
              <Guide remarks={data.remarks} />
            </section>
          </>
        )}

        <footer className="muted small">
          Rates & thresholds: TRACES chart FY 2025-26 · Excel is also saved in <span className="mono">backend/output</span> ·
          WinMan columns in the Excel are for you to fill in.
        </footer>
      </main>
    </div>
  );
}
