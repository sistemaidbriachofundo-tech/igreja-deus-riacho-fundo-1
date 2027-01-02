"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { clearToken, loadStoredToken } from "../lib/api";
import { accountProblem, deleteMyAccount } from "../lib/my-account";
import { withBasePath } from "../lib/paths";
import s from "./privacy-page.module.css";

export function DeleteAccountPanel() {
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    setSignedIn(Boolean(loadStoredToken()));
    setReady(true);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const token = loadStoredToken();
    if (!token) {
      setSignedIn(false);
      return;
    }
    const fields = new FormData(event.currentTarget);
    const password = String(fields.get("password") ?? "");
    const confirmation = String(fields.get("confirmation") ?? "").trim();
    if (!password) {
      setError("Informe a senha atual.");
      return;
    }
    if (confirmation !== "EXCLUIR") {
      setError("Digite EXCLUIR para confirmar.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await deleteMyAccount(token, password, confirmation);
      clearToken();
      setDone(true);
    } catch (caught) {
      setError(accountProblem(caught, "deletion"));
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className={s.panel}>
        <p>O acesso desta conta foi encerrado. A secretaria conserva o cadastro congregacional quando isso for necessário.</p>
        <div className={s.actions}><Link href="/">Voltar ao início</Link></div>
      </div>
    );
  }

  if (!ready) return <p className={s.note}>Carregando…</p>;

  if (!signedIn) {
    return (
      <div className={s.panel}>
        <p>Entre na sua conta para encerrar o acesso por aqui.</p>
        <div className={s.actions}>
          <Link href={"/login/?retorno=" + encodeURIComponent("/excluir-conta/")}>Entrar</Link>
        </div>
      </div>
    );
  }

  return (
    <form className={s.panel} onSubmit={submit}>
      <label>
        Senha atual
        <input name="password" type="password" autoComplete="current-password" maxLength={128} disabled={busy} />
      </label>
      <label>
        Digite EXCLUIR para confirmar
        <input name="confirmation" autoComplete="off" maxLength={16} disabled={busy} />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className={s.actions}>
        <button type="submit" disabled={busy}>{busy ? "Encerrando…" : "Encerrar acesso da conta"}</button>
      </div>
    </form>
  );
}
