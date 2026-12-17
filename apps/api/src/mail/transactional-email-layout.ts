/** Layout HTML compartilhável para e-mails transacionais (SMTP / Resend). */

export function escapeEmailHtml(value: string): string {
  return value.replace(/[&<>"']/g, (letter) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[letter] ?? letter,
  );
}

export type TransactionalEmailContent = {
  preheader?: string;
  eyebrow?: string;
  title: string;
  greeting: string;
  paragraphs: string[];
  cta?: { label: string; href: string };
  footnote?: string;
  details?: Array<{ label: string; value: string }>;
  images?: Array<{ cid: string; alt: string; caption?: string }>;
};

/**
 * Template table-based (compatível com clientes de e-mail).
 * Paleta alinhada ao portal: verde igreja + dourado discreto, sem “AI purple”.
 */
export function renderTransactionalEmailHtml(content: TransactionalEmailContent): string {
  const preheader = escapeEmailHtml(content.preheader ?? content.paragraphs[0] ?? "");
  const eyebrow = content.eyebrow ? escapeEmailHtml(content.eyebrow) : "Igreja de Deus — Riacho Fundo I";
  const title = escapeEmailHtml(content.title);
  const greeting = escapeEmailHtml(content.greeting);
  const paragraphs = content.paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 16px;font-size:16px;line-height:1.55;color:#3d4a44;">${escapeEmailHtml(p)}</p>`,
    )
    .join("");
  const details =
    content.details && content.details.length
      ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:8px 0 20px;border-collapse:collapse;">${content.details
          .map(
            (row) =>
              `<tr><td style="padding:8px 0;border-bottom:1px solid #e4ebe7;font-size:13px;color:#6b7872;width:38%;">${escapeEmailHtml(row.label)}</td><td style="padding:8px 0;border-bottom:1px solid #e4ebe7;font-size:14px;color:#1a2e26;font-weight:600;">${escapeEmailHtml(row.value)}</td></tr>`,
          )
          .join("")}</table>`
      : "";
  const images =
    content.images && content.images.length
      ? content.images
          .map(
            (img) =>
              `<div style="text-align:center;margin:18px 0;">${
                img.caption
                  ? `<p style="margin:0 0 8px;font-size:14px;color:#3d4a44;font-weight:600;">${escapeEmailHtml(img.caption)}</p>`
                  : ""
              }<img src="cid:${escapeEmailHtml(img.cid)}" width="220" height="220" alt="${escapeEmailHtml(img.alt)}" style="display:inline-block;border:0;border-radius:12px;" /></div>`,
          )
          .join("")
      : "";
  const cta = content.cta
    ? `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:8px 0 24px;"><tr><td style="border-radius:12px;background:#1e573f;"><a href="${escapeEmailHtml(content.cta.href)}" style="display:inline-block;padding:14px 26px;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:12px;">${escapeEmailHtml(content.cta.label)}</a></td></tr></table>`
    : "";
  const footnote = content.footnote
    ? `<p style="margin:0;font-size:13px;line-height:1.5;color:#6b7872;">${escapeEmailHtml(content.footnote)}</p>`
    : "";

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${title}</title>
</head>
<body style="margin:0;padding:0;background:#f3f6f4;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${preheader}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3f6f4;padding:28px 12px;">
  <tr>
    <td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #d8e3dc;">
        <tr>
          <td style="background:linear-gradient(135deg,#1e573f 0%,#2f6f52 70%,#c9a76b 160%);padding:28px 28px 24px;">
            <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:rgba(255,255,255,0.82);font-family:Georgia,'Times New Roman',serif;">${eyebrow}</p>
            <h1 style="margin:0;font-size:24px;line-height:1.25;color:#ffffff;font-family:Georgia,'Times New Roman',serif;font-weight:700;">${title}</h1>
          </td>
        </tr>
        <tr>
          <td style="padding:28px 28px 8px;font-family:Arial,Helvetica,sans-serif;">
            <p style="margin:0 0 16px;font-size:17px;line-height:1.5;color:#1a2e26;font-weight:600;">${greeting}</p>
            ${paragraphs}
            ${details}
            ${images}
            ${cta}
            ${footnote}
          </td>
        </tr>
        <tr>
          <td style="padding:18px 28px 26px;font-family:Arial,Helvetica,sans-serif;border-top:1px solid #e4ebe7;">
            <p style="margin:0;font-size:12px;line-height:1.5;color:#7a8781;">Secretaria · Igreja de Deus — Riacho Fundo I<br/>Este é um e-mail automático. Não responda a esta mensagem.</p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

export function renderAccessEmail(input: {
  purpose: "ACTIVATION" | "PASSWORD_RESET";
  name: string;
  link: string;
  expiresInHours: number;
}): { subject: string; text: string; html: string } {
  const reset = input.purpose === "PASSWORD_RESET";
  const firstName = input.name.trim().split(/\s+/)[0] || "pessoa";
  const subject = reset
    ? "Redefina sua senha — Igreja de Deus Riacho Fundo I"
    : "Ative seu acesso — Igreja de Deus Riacho Fundo I";
  const instruction = reset
    ? "Recebemos um pedido para recuperar o acesso à sua conta no painel da igreja."
    : "Foi criado um acesso para você no painel da Igreja de Deus — Riacho Fundo I.";
  const ctaLabel = reset ? "Redefinir minha senha" : "Definir minha senha";
  const title = reset ? "Redefinição de senha" : "Bem-vindo ao painel";
  const text = [
    `Olá, ${firstName}!`,
    "",
    instruction,
    "",
    `${ctaLabel} pelo link de uso único (válido por ${input.expiresInHours} h):`,
    input.link,
    "",
    "Se você não reconhece esta solicitação, ignore este e-mail.",
    "",
    "Secretaria — Igreja de Deus Riacho Fundo I",
  ].join("\n");
  const html = renderTransactionalEmailHtml({
    preheader: instruction,
    title,
    greeting: `Olá, ${firstName}!`,
    paragraphs: [
      instruction,
      `O botão abaixo abre um link de uso único, válido por ${input.expiresInHours} hora(s).`,
    ],
    cta: { label: ctaLabel, href: input.link },
    footnote:
      "Se o botão não funcionar, copie e cole o link no navegador. Se você não pediu este e-mail, pode ignorá-lo com segurança.",
  });
  return { subject, text, html };
}
