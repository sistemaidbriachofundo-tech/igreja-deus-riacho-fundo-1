import type { Metadata } from "next";
import Link from "next/link";
import { DeleteAccountPanel } from "../../components/DeleteAccountPanel";
import { PublicPage } from "../../components/PublicPortal";
import s from "../../components/privacy-page.module.css";

export const metadata: Metadata = {
  title: "Excluir conta",
  description: "Encerre o acesso da sua conta no sistema da Igreja de Deus no Riacho Fundo I.",
  robots: { index: false, follow: false },
};

export default function DeleteAccountPage() {
  return (
    <PublicPage>
      <main id="conteudo" tabIndex={-1} className={s.page}>
        <p className={s.kicker}>Conta</p>
        <h1>Excluir conta</h1>
        <p className={s.lead}>
          Você pode encerrar o acesso desta conta no aplicativo e no site. Depois da confirmação, a senha deixa de entrar no sistema e as sessões abertas são encerradas.
        </p>
        <p>
          A secretaria pode conservar o cadastro de membresia, presença e registros exigidos pela vida da igreja ou pela lei. Dados de crianças, cuidado pastoral e tesouraria continuam restritos à equipe autorizada.
        </p>
        <p>
          Se você for o único administrador ativo, peça a outro administrador para assumir esse acesso antes de encerrar a conta.
        </p>
        <DeleteAccountPanel />
        <p className={s.updated} style={{ marginTop: 28 }}>
          Detalhes do tratamento de dados estão na <Link href="/privacidade/">Política de Privacidade</Link>.
        </p>
      </main>
    </PublicPage>
  );
}
