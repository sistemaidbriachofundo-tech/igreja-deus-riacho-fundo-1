import type { Metadata } from "next";
import Link from "next/link";
import { PublicPage } from "../../components/PublicPortal";
import s from "../../components/privacy-page.module.css";

export const metadata: Metadata = {
  title: "Política de Privacidade",
  description: "Como a Igreja de Deus no Riacho Fundo I trata os dados do portal e do aplicativo ID Riacho 1.",
};

export default function PrivacyPage() {
  return (
    <PublicPage>
      <main id="conteudo" tabIndex={-1} className={s.page}>
        <p className={s.kicker}>Igreja de Deus · Riacho Fundo I</p>
        <h1>Política de Privacidade</h1>
        <p className={s.lead}>
          Esta política explica quais dados o portal e o aplicativo ID Riacho 1 tratam, para que fins, e quais são os seus direitos sob a Lei Geral de Proteção de Dados (LGPD).
        </p>
        <p className={s.updated}>Última atualização: 2 de janeiro de 2027</p>

        <section>
          <h2>1. Controlador</h2>
          <p>O controlador dos dados é a Igreja de Deus no Riacho Fundo I, Brasília/DF. O contato institucional é feito pelo portal igrejadeusrf1.com.br.</p>
        </section>

        <section>
          <h2>2. Quais dados tratamos</h2>
          <ul>
            <li>Dados de identificação e contato fornecidos no cadastro ou na atualização de membresia, como nome, e-mail, telefone e demais campos necessários à vida congregacional.</li>
            <li>Credenciais de acesso e, quando aplicável, autenticação em dois fatores para contas privilegiadas.</li>
            <li>Dados de participação, como escalas, ministérios, eventos, grupos e carteirinha digital. O QR Code da carteirinha usa um token opaco e não contém CPF, telefone ou e-mail.</li>
            <li>Comunicação da igreja, avisos e o conteúdo publicado no site e no aplicativo.</li>
            <li>Check-in do Kids, feito pela pessoa responsável. Códigos de retirada e dados de crianças ficam restritos à equipe autorizada e não aparecem no site público.</li>
            <li>Pedidos de oração, acompanhamento pastoral e registros de sentimento do membro, visíveis somente a quem tem o cuidado correspondente.</li>
            <li>Contribuições informadas pela própria pessoa. O sistema registra a intenção até a tesouraria confirmar o recebimento. O aplicativo não confirma pagamento por conta própria.</li>
            <li>Registros técnicos mínimos de segurança, como auditoria de acesso, sem armazenar senha em texto puro.</li>
          </ul>
        </section>

        <section>
          <h2>3. Finalidades</h2>
          <ul>
            <li>Gestão de membresia, secretaria, pastoral e ministérios.</li>
            <li>Emissão e validação de carteirinha digital.</li>
            <li>Comunicação institucional e operacional autorizada.</li>
            <li>Cuidado de crianças, grupos e acompanhamento da vida da igreja.</li>
            <li>Segurança da conta, prevenção a abuso e cumprimento legal.</li>
          </ul>
        </section>

        <section>
          <h2>4. Base legal</h2>
          <p>Tratamos dados com base no legítimo interesse da organização religiosa para administrar a vida congregacional, no cumprimento de obrigação legal quando couber, e no consentimento quando este for solicitado de forma específica, por exemplo em formulários públicos de interesse em voluntariado.</p>
        </section>

        <section>
          <h2>5. Compartilhamento</h2>
          <p>Não vendemos dados pessoais. O acesso interno é restrito por perfil e igreja. Prestadores de infraestrutura, como hospedagem e e-mail transacional, processam dados apenas para operar o serviço, sob contrato e instruções da igreja.</p>
        </section>

        <section>
          <h2>6. Retenção e segurança</h2>
          <p>Mantemos os dados enquanto houver vínculo congregacional ou necessidade administrativa ou legal. Adotamos HTTPS, controle de acesso por papéis, auditoria e medidas técnicas proporcionais ao risco.</p>
        </section>

        <section>
          <h2>7. Seus direitos</h2>
          <p>Você pode solicitar confirmação de tratamento, acesso, correção, anonimização, portabilidade quando aplicável, informação sobre compartilhamentos e oposição, nos termos da lei. Use a área autenticada do portal ou os canais oficiais da igreja.</p>
          <p>Para encerrar o acesso da conta, use <Link href="/excluir-conta/">Excluir conta</Link>. O login é desativado na hora. A secretaria conserva o cadastro congregacional quando a lei ou a vida da igreja exigirem.</p>
        </section>

        <section>
          <h2>8. Aplicativo móvel</h2>
          <p>O aplicativo ID Riacho 1, para Android e iOS, mostra o mesmo sistema da igreja e usa a API em api.igrejadeusrf1.com.br. A câmera é pedida somente para ler o QR Code de check-in. O aplicativo não pede localização.</p>
        </section>

        <section>
          <h2>9. Alterações</h2>
          <p>Podemos atualizar esta política. A data no topo desta página indica a versão vigente. Mudanças relevantes serão comunicadas pelos canais oficiais quando necessário.</p>
        </section>
      </main>
    </PublicPage>
  );
}
