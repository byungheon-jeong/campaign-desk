import { useEffect, useState } from "react";
import type { ModelRef, ProviderId, RoleName, Settings, SettingsPublic } from "@desk/contracts";
import type { Api } from "../api.ts";
import { money } from "../words.ts";

const ROLES: Array<{ id: RoleName; title: string; note: string; sameAs?: RoleName }> = [
  { id: "interpreter", title: "Reads back orders", note: "Sees only what Charles knows." },
  { id: "referee", title: "Referee", note: "Sees the hidden truth. Sets the odds; the dice are thrown by the desk." },
  { id: "narrator", title: "Writes the scene", note: "Sees only what Charles knows." },
  { id: "ask", title: "Answers questions", note: "Sees only what Charles knows." },
  { id: "reveal", title: "Reveals hidden truth", note: "Used only when you step outside the story and confirm." },
  { id: "researcher", title: "Looks things up", note: "Searches real sources. Never sees the hidden truth.", sameAs: "ask" },
  { id: "chronicler", title: "Keeps the chronicle", note: "Folds older turns into chapters. Sees only the entries it is folding.", sameAs: "narrator" },
];
const FALLBACK: ModelRef = { provider: "fake", model: "fake" };
const PROVIDERS: Array<{ id: ProviderId; title: string }> = [
  { id: "anthropic", title: "Anthropic" },
  { id: "openrouter", title: "OpenRouter" },
  { id: "custom", title: "Custom endpoint" },
  { id: "fake", title: "Built-in stand-in (no key)" },
];
/** Suggestions only: the model field is free text. Anthropic ids as currently published. */
const SUGGESTIONS: Record<ProviderId, string[]> = {
  anthropic: ["claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5", "claude-fable-5-2"],
  openrouter: [],
  custom: [],
  fake: ["fake"],
};
const PLACEHOLDER: Record<ProviderId, string> = {
  anthropic: "claude-opus-5-6",
  openrouter: "The model's name exactly as OpenRouter lists it",
  custom: "The model name your endpoint expects",
  fake: "fake",
};

function toSettings(s: SettingsPublic): Settings {
  return { roles: s.roles, customBaseUrl: s.customBaseUrl, budget: s.budget };
}

export function SettingsPanel({ api, initial, onSaved }: { api: Api; initial: SettingsPublic; onSaved: (s: SettingsPublic) => void }) {
  const [pub, setPub] = useState<SettingsPublic>(initial);
  const [form, setForm] = useState<Settings>(() => toSettings(initial));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [keys, setKeys] = useState<Partial<Record<ProviderId, string>>>({});
  const [keyBusy, setKeyBusy] = useState<ProviderId | null>(null);
  const [tests, setTests] = useState<Partial<Record<RoleName, { busy: boolean; ok?: boolean; detail?: string }>>>({});

  useEffect(() => {
    let live = true;
    api.settings().then((s) => {
      if (!live) return;
      setPub(s);
      setForm((f) => (dirty ? f : toSettings(s)));
    }, () => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
  const setRole = (role: RoleName, patch: Partial<ModelRef>) => {
    setDirty(true);
    setMessage(null);
    setForm((f) => {
      const cur = f.roles[role] ?? effective(f, role);
      const next = { ...cur, ...patch };
      if (patch.provider && patch.provider !== cur.provider) next.model = patch.provider === "fake" ? "fake" : SUGGESTIONS[patch.provider][0] ?? "";
      return { ...f, roles: { ...f.roles, [role]: next } };
    });
  };
  /** A role left out of the record does the same as the job it follows. */
  function effective(f: Settings, role: RoleName): ModelRef {
    const own = f.roles[role];
    if (own) return own;
    const sameAs = ROLES.find((r) => r.id === role)?.sameAs;
    return (sameAs && f.roles[sameAs]) || FALLBACK;
  }
  const clearRole = (role: RoleName) => {
    setDirty(true);
    setMessage(null);
    setForm((f) => {
      const roles = { ...f.roles };
      delete roles[role];
      return { ...f, roles };
    });
  };
  const usesCustom = ROLES.some((r) => effective(form, r.id).provider === "custom");

  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      const s = await api.saveSettings({ ...form, customBaseUrl: form.customBaseUrl?.trim() || undefined });
      setPub(s);
      setForm(toSettings(s));
      setDirty(false);
      onSaved(s);
      setMessage({ ok: true, text: "Saved." });
    } catch (e) {
      setMessage({ ok: false, text: errText(e) });
    } finally {
      setSaving(false);
    }
  }
  async function storeKey(p: ProviderId) {
    const key = keys[p] ?? "";
    setKeyBusy(p);
    try {
      const s = await api.setKey(p, key);
      setPub(s);
      setForm((f) => (dirty ? { ...f, roles: f.roles } : toSettings(s)));
      onSaved(s);
      setKeys((k) => ({ ...k, [p]: "" }));
    } catch (e) {
      setMessage({ ok: false, text: errText(e) });
    } finally {
      setKeyBusy(null);
    }
  }
  async function test(role: RoleName) {
    const ref = effective(form, role);
    setTests((t) => ({ ...t, [role]: { busy: true } }));
    try {
      const r = await api.test(ref);
      setTests((t) => ({ ...t, [role]: { busy: false, ok: r.ok, detail: r.detail } }));
    } catch (e) {
      setTests((t) => ({ ...t, [role]: { busy: false, ok: false, detail: errText(e) } }));
    }
  }

  const monthPct = pub.budget.perMonthUsd > 0 ? Math.min(100, (pub.spentThisMonthUsd / pub.budget.perMonthUsd) * 100) : 0;

  return (
    <div className="settings">
      <section>
        <h3>Who does each job</h3>
        <p className="quiet">Each job can use a different service and model. Type any model name; the list only suggests.</p>
        {ROLES.map((r) => {
          const ref = effective(form, r.id);
          const inherits = r.sameAs !== undefined && form.roles[r.id] === undefined;
          const sameTitle = r.sameAs ? ROLES.find((x) => x.id === r.sameAs)?.title ?? r.sameAs : "";
          const t = tests[r.id];
          const listId = `models-${r.id}`;
          return (
            <div key={r.id} className="role-row">
              <div className="role-title"><b>{r.title}</b><span className="quiet">{r.note}</span></div>
              <label>
                <span>Service</span>
                <select value={inherits ? "" : ref.provider}
                        onChange={(e) => (e.target.value === "" ? clearRole(r.id) : setRole(r.id, { provider: e.target.value as ProviderId }))}>
                  {r.sameAs && <option value="">Same as “{sameTitle}”</option>}
                  {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                </select>
              </label>
              <label className="grow">
                <span>Model</span>
                <input type="text" list={listId} value={ref.model} placeholder={PLACEHOLDER[ref.provider]} spellCheck={false} autoComplete="off"
                       disabled={inherits || ref.provider === "fake"} onChange={(e) => setRole(r.id, { model: e.target.value })} />
                <datalist id={listId}>{SUGGESTIONS[ref.provider].map((m) => <option key={m} value={m} />)}</datalist>
              </label>
              <button type="button" className="btn" disabled={t?.busy} onClick={() => void test(r.id)}>{t?.busy ? "Testing…" : "Test connection"}</button>
              {t && !t.busy && <p className={`test-result ${t.ok ? "ok" : "bad"}`}>{t.ok ? "✓" : "✗"} {t.detail}</p>}
              {ref.provider !== "fake" && !pub.hasKey[ref.provider] && <p className="test-result bad">No key is stored for this service yet.</p>}
            </div>
          );
        })}
        <label className={`field${usesCustom ? "" : " dim"}`}>
          <span>Custom endpoint address</span>
          <input type="url" value={form.customBaseUrl ?? ""} placeholder="http://127.0.0.1:11434/v1" spellCheck={false}
                 onChange={(e) => { setDirty(true); setMessage(null); setForm((f) => ({ ...f, customBaseUrl: e.target.value })); }} />
          <span className="quiet">Any OpenAI-compatible address, including one on this machine.</span>
        </label>
      </section>

      <section>
        <h3>Keys</h3>
        <p className="quiet">A key is sent to the desk's own server and kept there. It is never shown again.</p>
        {PROVIDERS.filter((p) => p.id !== "fake").map((p) => (
          <form key={p.id} className="key-row" onSubmit={(e) => { e.preventDefault(); void storeKey(p.id); }}>
            <span className="key-name">{p.title}</span>
            <span className={`tag ${pub.hasKey[p.id] ? "ok" : ""}`}>{pub.hasKey[p.id] ? "Key stored" : "No key stored"}</span>
            <input type="password" value={keys[p.id] ?? ""} placeholder={pub.hasKey[p.id] ? "Enter a new key to replace it" : "Paste the key"} autoComplete="off"
                   aria-label={`${p.title} key`} onChange={(e) => setKeys((k) => ({ ...k, [p.id]: e.target.value }))} />
            <button type="submit" className="btn" disabled={keyBusy === p.id || !(keys[p.id] ?? "").trim()}>{keyBusy === p.id ? "Storing…" : "Store key"}</button>
          </form>
        ))}
      </section>

      <section>
        <h3>Budget</h3>
        <div className="budget-row">
          <label>
            <span>Most for one turn (US dollars)</span>
            <input type="number" min={0} step={0.05} value={form.budget.perTurnUsd}
                   onChange={(e) => { setDirty(true); setMessage(null); setForm((f) => ({ ...f, budget: { ...f.budget, perTurnUsd: Number(e.target.value) || 0 } })); }} />
          </label>
          <label>
            <span>Most for one month (US dollars)</span>
            <input type="number" min={0} step={1} value={form.budget.perMonthUsd}
                   onChange={(e) => { setDirty(true); setMessage(null); setForm((f) => ({ ...f, budget: { ...f.budget, perMonthUsd: Number(e.target.value) || 0 } })); }} />
          </label>
        </div>
        <p>Spent this month: <b>{money(pub.spentThisMonthUsd)}</b> of {money(pub.budget.perMonthUsd)}.</p>
        <div className="meter" role="img" aria-label={`${Math.round(monthPct)} per cent of the month's budget spent`}><span style={{ width: `${monthPct}%` }} /></div>
      </section>

      <div className="actions sticky">
        <button type="button" className="btn primary" disabled={!dirty || saving} onClick={() => void save()}>{saving ? "Saving…" : "Save settings"}</button>
        {message && <span className={message.ok ? "ok-text" : "bad-text"} role="status">{message.text}</span>}
        {dirty && !message && <span className="quiet">Changes not yet saved.</span>}
      </div>
    </div>
  );
}
