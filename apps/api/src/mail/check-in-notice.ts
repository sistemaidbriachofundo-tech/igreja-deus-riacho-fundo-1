import QRCode from "qrcode";
import type { MailService } from "./mail.service";
import { renderTransactionalEmailHtml } from "./transactional-email-layout";

export async function queueEventCheckInNotice(
  mail: MailService | undefined,
  input: {
    registrationId: string;
    to: string | null | undefined;
    eventName: string;
    checkInCode: string;
    tickets?: { position: number; code: string }[];
  },
) {
  if (!mail || !input.to) return { queued: false as const };
  const codes = input.tickets?.length ? input.tickets : [{ position: 1, code: input.checkInCode }];
  const attachments = await Promise.all(codes.map(async ticket => ({
    filename: codes.length === 1 ? "check-in.png" : `check-in-${ticket.position}.png`,
    cid: codes.length === 1 ? "check-in-qr" : `check-in-qr-${ticket.position}`,
    content: await QRCode.toBuffer(ticket.code, { margin: 4, errorCorrectionLevel: "M", width: 240 }),
  })));
  const receipt = await mail.deliverOnce(
    {
      idempotencyKey: `event-checkin:${input.registrationId}`,
      to: input.to,
      subject: `Inscrição confirmada — ${input.eventName}`,
      text: [
        `Sua inscrição em ${input.eventName} está confirmada.`,
        "Apresente cada ingresso individual no check-in do evento.",
        ...codes.map(ticket => `Ingresso ${ticket.position}: ${ticket.code}`),
      ].join("\n"),
      html: renderTransactionalEmailHtml({
        title: "Inscrição confirmada",
        greeting: "Olá!",
        paragraphs: [
          `Sua inscrição em ${input.eventName} está confirmada.`,
          "Apresente o QR Code abaixo no check-in do evento.",
        ],
        images: codes.map((ticket, index) => ({
          cid: attachments[index].cid,
          alt: `QR do ingresso ${ticket.position}`,
          caption: codes.length > 1 ? `Ingresso ${ticket.position} · ${ticket.code}` : ticket.code,
        })),
        footnote: "Guarde este e-mail. Cada ingresso é individual.",
      }),
      attachments,
    },
    { required: false },
  );
  return { queued: true as const, receipt };
}

export async function queueParticipantTicketNotices(
  mail: MailService | undefined,
  input: { eventName: string; tickets: Array<{ id: string; position: number; code: string; email: string }> },
) {
  if (!mail) return { queued: false as const, count: 0 };
  let count = 0;
  for (const ticket of input.tickets) {
    const content = await QRCode.toBuffer(ticket.code, { margin: 4, errorCorrectionLevel: "M", width: 240 });
    await mail.deliverOnce({
      idempotencyKey: `event-ticket:${ticket.id}`,
      to: ticket.email,
      subject: `Seu ingresso — ${input.eventName}`,
      text: `Seu ingresso para ${input.eventName} está confirmado.\nApresente este QR no dia do evento.\nIngresso ${ticket.position}: ${ticket.code}`,
      html: renderTransactionalEmailHtml({
        title: "Seu ingresso",
        greeting: "Olá!",
        paragraphs: [
          `Seu ingresso para ${input.eventName} está confirmado.`,
          "Apresente o QR Code no dia do evento.",
        ],
        images: [{
          cid: `ingresso-${ticket.position}`,
          alt: `QR do ingresso ${ticket.position}`,
          caption: `Ingresso ${ticket.position} · ${ticket.code}`,
        }],
      }),
      attachments: [{ filename: `ingresso-${ticket.position}.png`, cid: `ingresso-${ticket.position}`, content }],
    }, { required: false });
    count += 1;
  }
  return { queued: true as const, count };
}
