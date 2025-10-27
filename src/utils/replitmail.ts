import { z } from "zod";

// Zod schema matching the backend implementation
export const zSmtpMessage = z.object({
  from: z
    .string()
    .optional()
    .describe("Sender email address with display name"),
  to: z
    .union([z.string().email(), z.array(z.string().email())])
    .describe("Recipient email address(es)"),
  cc: z
    .union([z.string().email(), z.array(z.string().email())])
    .optional()
    .describe("CC recipient email address(es)"),
  replyTo: z
    .string()
    .optional()
    .describe("Reply-to email address"),
  subject: z.string().describe("Email subject"),
  text: z.string().optional().describe("Plain text body"),
  html: z.string().optional().describe("HTML body"),
  attachments: z
    .array(
      z.object({
        filename: z.string().describe("File name"),
        content: z.string().describe("Base64 encoded content"),
        contentType: z.string().optional().describe("MIME type"),
        encoding: z
          .enum(["base64", "7bit", "quoted-printable", "binary"])
          .default("base64"),
      })
    )
    .optional()
    .describe("Email attachments"),
});

export type SmtpMessage = z.infer<typeof zSmtpMessage>

function getAuthToken(): string {
  const xReplitToken = process.env.REPL_IDENTITY
    ? "repl " + process.env.REPL_IDENTITY
    : process.env.WEB_REPL_RENEWAL
      ? "depl " + process.env.WEB_REPL_RENEWAL
      : null;

  if (!xReplitToken) {
    throw new Error(
      "No authentication token found. Please set REPL_IDENTITY or ensure you're running in Replit environment."
    );
  }

  return xReplitToken;
}

export async function sendEmail(message: SmtpMessage): Promise<{
  accepted: string[];
  rejected: string[];
  pending?: string[];
  messageId: string;
  response: string;
}> {
  const authToken = getAuthToken();

  console.log('🔐 Using auth token type:', authToken.substring(0, 4));

  const response = await fetch(
    "https://connectors.replit.com/api/v2/mailer/send",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X_REPLIT_TOKEN": authToken,
      },
      body: JSON.stringify({
        from: message.from || "CybaemTech License System <noreply@replitmail.com>",
        replyTo: message.replyTo || "Accounts@cybaemtech.com",
        to: message.to,
        cc: message.cc,
        subject: message.subject,
        text: message.text,
        html: message.html,
        attachments: message.attachments,
      }),
    }
  );

  if (!response.ok) {
    const errorText = await response.text();
    let errorMessage = `Failed to send email (${response.status} ${response.statusText})`;
    
    try {
      const error = JSON.parse(errorText);
      errorMessage = error.message || errorMessage;
    } catch {
      errorMessage = `${errorMessage}: ${errorText}`;
    }
    
    console.error('❌ Email send failed:', {
      status: response.status,
      statusText: response.statusText,
      error: errorMessage
    });
    
    throw new Error(errorMessage);
  }

  const result = await response.json();
  
  // Check if any recipients were actually accepted
  if (!result.accepted || result.accepted.length === 0) {
    const errorMsg = `No recipients accepted email. Rejected: ${JSON.stringify(result.rejected || [])}${result.pending ? `, Pending: ${JSON.stringify(result.pending)}` : ''}`;
    console.error('❌ Email rejected by all recipients:', result);
    throw new Error(errorMsg);
  }

  // Log successful send with details
  console.log('✅ Email sent successfully:', {
    accepted: result.accepted,
    rejected: result.rejected || [],
    pending: result.pending || [],
    messageId: result.messageId
  });

  return result;
}