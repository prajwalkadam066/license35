import nodemailer from 'nodemailer';
import SMTPTransport from 'nodemailer/lib/smtp-transport';

interface License {
  id: string;
  tool_name: string;
  vendor: string;
  serial_no: string;
  expiration_date: string;
  cost_per_user: string;
  quantity: number;
  total_cost: string;
  total_cost_inr: string;
  currency_code: string;
  client_name: string;
  client_email: string;
  purchase_date: string;
}

export class SMTPEmailService {
  private transporter: nodemailer.Transporter<SMTPTransport.SentMessageInfo> | null = null;
  private fromEmail: string;
  private adminEmail: string;

  constructor(adminEmail: string = 'admin@company.com') {
    this.adminEmail = adminEmail;
    this.fromEmail = process.env.SMTP_FROM_EMAIL || 'noreply@cybaemtech.com';
    this.initializeTransporter();
  }

  private initializeTransporter(): void {
    const smtpHost = process.env.SMTP_HOST;
    const smtpPort = parseInt(process.env.SMTP_PORT || '587', 10);
    const smtpUsername = process.env.SMTP_USERNAME;
    const smtpPassword = process.env.SMTP_PASSWORD;

    if (!smtpHost || !smtpUsername || !smtpPassword) {
      console.warn('⚠️  SMTP credentials not configured. SMTP email service will not be available.');
      return;
    }

    try {
      this.transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465, // true for 465, false for other ports
        auth: {
          user: smtpUsername,
          pass: smtpPassword,
        },
        tls: {
          rejectUnauthorized: false, // Accept self-signed certificates
          ciphers: 'SSLv3'
        }
      });

      console.log(`✅ SMTP Email Service initialized: ${smtpHost}:${smtpPort}`);
      console.log(`📧 Sending from: ${this.fromEmail}`);
    } catch (error) {
      console.error('❌ Failed to initialize SMTP transporter:', error);
      this.transporter = null;
    }
  }

  async sendExpiryEmail(
    recipients: string[],
    subject: string,
    htmlBody: string,
    textBody: string
  ): Promise<{ accepted: string[]; rejected: string[] }> {
    if (!this.transporter) {
      throw new Error('SMTP transporter not initialized. Please configure SMTP credentials.');
    }

    try {
      console.log(`📤 Sending email via SMTP to: ${recipients.join(', ')}`);
      
      const mailOptions = {
        from: `"CybaemTech License System" <${this.fromEmail}>`,
        to: recipients.join(', '),
        subject: subject,
        html: htmlBody,
        text: textBody,
        replyTo: 'Accounts@cybaemtech.com',
        headers: {
          'X-Priority': '1',
          'X-MSMail-Priority': 'High',
          'Importance': 'high'
        }
      };

      const info = await this.transporter.sendMail(mailOptions);

      console.log(`✅ SMTP Email sent successfully`);
      console.log(`   Message ID: ${info.messageId}`);
      console.log(`   Accepted: ${info.accepted.join(', ')}`);
      if (info.rejected && info.rejected.length > 0) {
        console.log(`   Rejected: ${info.rejected.join(', ')}`);
      }

      return {
        accepted: info.accepted as string[],
        rejected: (info.rejected as string[]) || []
      };
    } catch (error) {
      console.error('❌ SMTP Email sending failed:', error);
      throw error;
    }
  }

  async testConnection(): Promise<boolean> {
    if (!this.transporter) {
      console.error('❌ SMTP transporter not initialized');
      return false;
    }

    try {
      await this.transporter.verify();
      console.log('✅ SMTP server connection verified');
      return true;
    } catch (error) {
      console.error('❌ SMTP server connection failed:', error);
      return false;
    }
  }

  isConfigured(): boolean {
    return this.transporter !== null;
  }
}
