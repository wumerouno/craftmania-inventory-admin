import nodemailer from 'nodemailer';

type ContactEmailInput = {
  name: string;
  email: string;
  subject?: string;
  message: string;
};

type CommissionInquiryEmailInput = {
  name: string;
  email: string;
  phone?: string;
  eventDate?: string;
  commissionType: string;
  details: string;
  orderNumber?: string;
  occasion?: string;
  selectedItems?: string;
};

export async function sendContactEmail(input: ContactEmailInput) {
  const subject = input.subject?.trim() || 'General Enquiry';

  await getTransporter().sendMail({
    to: process.env.CONTACT_TO_EMAIL || 'info@craftmaniahub.com',
    from: formatFromAddress(),
    replyTo: input.email,
    subject: `New Contact Request: ${subject}`,
    html: `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #331e36; border-bottom: 1px solid #eee; padding-bottom: 10px;">New Contact Request</h2>
        <p><strong>Name:</strong> ${escapeHtml(input.name)}</p>
        <p><strong>Email:</strong> ${escapeHtml(input.email)}</p>
        <p><strong>Subject:</strong> ${escapeHtml(subject)}</p>
        <br/>
        <p><strong>Message:</strong></p>
        <p style="background: #f9f9f9; padding: 15px; border-radius: 4px; border: 1px solid #eee;">
          ${escapeHtml(input.message).replace(/\n/g, '<br/>')}
        </p>
      </div>
    `,
  });
}

export async function sendCommissionInquiryEmail(input: CommissionInquiryEmailInput) {
  await getTransporter().sendMail({
    to: process.env.CONTACT_TO_EMAIL || 'info@craftmaniahub.com',
    from: formatFromAddress(),
    replyTo: input.email,
    subject: `New Commission Inquiry: ${input.name}`,
    html: `
      <div style="font-family: sans-serif; max-width: 640px; margin: 0 auto;">
        <h2 style="color: #331e36; border-bottom: 1px solid #eee; padding-bottom: 10px;">New Commission Inquiry</h2>
        <p><strong>Name:</strong> ${escapeHtml(input.name)}</p>
        <p><strong>Email:</strong> ${escapeHtml(input.email)}</p>
        <p><strong>Phone:</strong> ${escapeHtml(input.phone || 'Not provided')}</p>
        ${input.orderNumber ? `<p><strong>Order number:</strong> ${escapeHtml(input.orderNumber)}</p>` : ''}
        ${input.occasion ? `<p><strong>Occasion:</strong> ${escapeHtml(input.occasion)}</p>` : ''}
        <p><strong>Event date:</strong> ${escapeHtml(input.eventDate || 'Not provided')}</p>
        <p><strong>Commission type:</strong> ${escapeHtml(input.commissionType)}</p>
        ${
          input.selectedItems
            ? `<p><strong>Selected base styles:</strong></p>
        <p style="background: #f9f9f9; padding: 15px; border-radius: 4px; border: 1px solid #eee;">
          ${escapeHtml(input.selectedItems).replace(/\n/g, '<br/>')}
        </p>`
            : ''
        }
        <br/>
        <p><strong>Vision / details:</strong></p>
        <p style="background: #f9f9f9; padding: 15px; border-radius: 4px; border: 1px solid #eee;">
          ${escapeHtml(input.details).replace(/\n/g, '<br/>')}
        </p>
      </div>
    `,
  });
}

function getTransporter() {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'mail.craftmaniahub.com',
    port: Number(process.env.SMTP_PORT) || 465,
    secure: process.env.SMTP_SECURE !== 'false',
    auth:
      process.env.SMTP_USER && process.env.SMTP_PASS
        ? {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS,
          }
        : undefined,
  });
}

function formatFromAddress() {
  const address = process.env.SMTP_FROM_ADDRESS || 'info@craftmaniahub.com';
  const name = process.env.SMTP_FROM_NAME || 'Craftmania Hub';
  return `${name} <${address}>`;
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}
