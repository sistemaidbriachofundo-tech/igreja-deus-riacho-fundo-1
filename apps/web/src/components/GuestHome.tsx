import { withBasePath } from "../lib/paths";
import s from "./guest-home.module.css";

/** Espaço do convidado. Não consulta pessoas, caixa, escalas nem outros cadastros. */
export function GuestHome() {
  return (
    <section className={s.panel} data-guest-home="true">
      <p className={s.kicker}>Convidado</p>
      <h1>Seu acesso fica na sua inscrição</h1>
      <p>
        Esta conta não abre secretaria, tesouraria, pessoas da congregação nem escalas de liderança.
        Inscrições de outras pessoas também ficam de fora.
      </p>
      <ul>
        <li><a href={withBasePath("/#agenda")}>Agenda pública</a></li>
        <li><a href={withBasePath("/eventos/inscricao/")}>Inscrição em eventos</a></li>
        <li><a href={withBasePath("/app/minha-conta/")}>Minha conta</a></li>
      </ul>
    </section>
  );
}
