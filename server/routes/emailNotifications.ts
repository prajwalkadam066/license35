import { Router, Request, Response } from 'express';
import { EmailService } from '../emailService';
import { ResendEmailService } from '../lib/resendEmailService';

const router = Router();

// Set admin email (can be configured via environment variable)
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'admin@company.com').trim();
const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:8000';

// Create email service instances
const emailService = new EmailService(API_BASE_URL, ADMIN_EMAIL);
const resendEmailService = new ResendEmailService(API_BASE_URL, ADMIN_EMAIL);

// POST /api/notifications/check-expiring-licenses
// Check for expiring licenses and send email notifications (using ReplitMail)
router.post('/check-expiring-licenses', async (req: Request, res: Response) => {
  try {
    console.log('📧 Manual email notification check triggered (ReplitMail)');
    
    const result = await emailService.checkAndSendNotifications();
    
    res.json({
      success: result.success,
      message: result.message,
      emailsSent: result.emailsSent,
      errors: result.errors,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('❌ Email notification check failed:', error);
    
    res.status(500).json({
      success: false,
      error: 'Failed to check and send email notifications',
      message: error instanceof Error ? error.message : 'Unknown error',
      timestamp: new Date().toISOString()
    });
  }
});

// GET /api/notifications/test-email
// Test email functionality (for debugging)
router.get('/test-email', async (req: Request, res: Response) => {
  try {
    const testEmail = (req.query.email as string) || ADMIN_EMAIL;
    
    if (!testEmail) {
      return res.status(400).json({
        success: false,
        error: 'No email address provided',
        hint: 'Add ?email=your@email.com to the URL'
      });
    }

    // Check auth tokens
    const replIdentity = process.env.REPL_IDENTITY;
    const webReplRenewal = process.env.WEB_REPL_RENEWAL;
    const authAvailable = !!(replIdentity || webReplRenewal);

    console.log('🔍 Email Test Diagnostics:');
    console.log('  - Target email:', testEmail);
    console.log('  - REPL_IDENTITY:', replIdentity ? 'Available' : 'Not set');
    console.log('  - WEB_REPL_RENEWAL:', webReplRenewal ? 'Available' : 'Not set');
    console.log('  - Auth token available:', authAvailable);

    if (!authAvailable) {
      return res.status(500).json({
        success: false,
        error: 'No Replit authentication token found',
        message: 'REPL_IDENTITY and WEB_REPL_RENEWAL are both missing. Email sending requires Replit environment authentication.',
        diagnostics: {
          REPL_IDENTITY: !!replIdentity,
          WEB_REPL_RENEWAL: !!webReplRenewal,
          environment: process.env.NODE_ENV || 'development'
        }
      });
    }

    const { sendEmail } = await import('../../src/utils/replitmail');
    
    const result = await sendEmail({
      to: testEmail,
      subject: '🧪 Test Email from License Management System',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
          <h2 style="color: #4f46e5;">✅ Email Test Successful!</h2>
          <p>This is a test email from your License Management System.</p>
          <p>If you received this, email notifications are working correctly!</p>
          <hr style="border: 1px solid #e5e7eb; margin: 20px 0;" />
          <p style="color: #6b7280; font-size: 14px;">
            Sent at: ${new Date().toISOString()}<br />
            Environment: ${process.env.NODE_ENV || 'development'}
          </p>
        </div>
      `,
      text: `✅ Email Test Successful!\n\nThis is a test email from your License Management System.\nIf you received this, email notifications are working correctly!\n\nSent at: ${new Date().toISOString()}\nEnvironment: ${process.env.NODE_ENV || 'development'}`
    });

    console.log('✅ Test email sent successfully:', {
      accepted: result.accepted,
      rejected: result.rejected,
      messageId: result.messageId
    });

    res.json({
      success: true,
      message: 'Test email sent successfully! Check your inbox.',
      details: {
        accepted: result.accepted,
        rejected: result.rejected || [],
        pending: result.pending || [],
        messageId: result.messageId,
        timestamp: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('❌ Test email failed:', error);
    
    res.status(500).json({
      success: false,
      error: 'Failed to send test email',
      message: error instanceof Error ? error.message : 'Unknown error',
      hint: 'Check server logs for more details'
    });
  }
});

// GET /api/notifications/test-smtp
// Test SMTP email delivery (company email server)
router.get('/test-smtp', async (req: Request, res: Response) => {
  try {
    const testEmail = (req.query.email as string) || ADMIN_EMAIL;
    
    if (!testEmail) {
      return res.status(400).json({
        success: false,
        error: 'No email address provided',
        hint: 'Add ?email=your@email.com to the URL'
      });
    }

    console.log('🔍 SMTP Email Test:');
    console.log('  - Target email:', testEmail);

    const { SMTPEmailService } = await import('../lib/smtpEmailService');
    const smtpService = new SMTPEmailService(ADMIN_EMAIL);

    if (!smtpService.isConfigured()) {
      return res.status(500).json({
        success: false,
        error: 'SMTP not configured',
        message: 'Please configure SMTP credentials (SMTP_HOST, SMTP_PORT, SMTP_USERNAME, SMTP_PASSWORD, SMTP_FROM_EMAIL)',
        hint: 'Add these secrets in the Replit Secrets tab'
      });
    }

    // Test connection first
    const connectionOk = await smtpService.testConnection();
    if (!connectionOk) {
      return res.status(500).json({
        success: false,
        error: 'SMTP connection failed',
        message: 'Unable to connect to SMTP server. Please check your credentials.',
        hint: 'Verify SMTP_HOST, SMTP_PORT, SMTP_USERNAME, and SMTP_PASSWORD'
      });
    }

    const result = await smtpService.sendExpiryEmail(
      [testEmail],
      '✅ SMTP Test Email - License Management System',
      `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
          <h2 style="color: #10b981;">✅ SMTP Email Working!</h2>
          <p>This email was sent using your <strong>company SMTP server</strong>.</p>
          <p><strong>Why this matters:</strong> Emails sent from your company email server are authenticated and trusted, ensuring they reach the inbox instead of junk/spam folders.</p>
          <hr style="border: 1px solid #e5e7eb; margin: 20px 0;" />
          <p style="color: #6b7280; font-size: 14px;">
            <strong>Delivery Details:</strong><br />
            Sent from: ${process.env.SMTP_FROM_EMAIL || 'your SMTP server'}<br />
            Sent at: ${new Date().toISOString()}<br />
            Service: Company SMTP Server (Authenticated)
          </p>
        </div>
      `,
      `✅ SMTP Email Working!\n\nThis email was sent using your company SMTP server.\n\nWhy this matters: Emails sent from your company email server are authenticated and trusted, ensuring they reach the inbox instead of junk/spam folders.\n\nSent from: ${process.env.SMTP_FROM_EMAIL || 'your SMTP server'}\nSent at: ${new Date().toISOString()}\nService: Company SMTP Server (Authenticated)`
    );

    console.log('✅ SMTP test email sent successfully');

    res.json({
      success: true,
      message: 'SMTP test email sent successfully! Check your inbox.',
      details: {
        accepted: result.accepted,
        rejected: result.rejected,
        from: process.env.SMTP_FROM_EMAIL,
        to: testEmail,
        timestamp: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('❌ SMTP test failed:', error);
    
    res.status(500).json({
      success: false,
      error: 'Failed to send SMTP test email',
      message: error instanceof Error ? error.message : 'Unknown error',
      hint: 'Check SMTP credentials and server configuration'
    });
  }
});

// GET /api/notifications/test-resend
// Test Resend email delivery (proper authenticated sender)
router.get('/test-resend', async (req: Request, res: Response) => {
  try {
    const testEmail = (req.query.email as string) || ADMIN_EMAIL;
    
    if (!testEmail) {
      return res.status(400).json({
        success: false,
        error: 'No email address provided',
        hint: 'Add ?email=your@email.com to the URL'
      });
    }

    console.log('🔍 Resend Email Test:');
    console.log('  - Target email:', testEmail);

    const { getUncachableResendClient } = await import('../lib/resendClient');
    const { client, fromEmail } = await getUncachableResendClient();
    
    console.log('  - Sending from:', fromEmail);

    const result = await client.emails.send({
      from: 'CybaemTech License System <onboarding@resend.dev>',
      to: [testEmail],
      subject: '✅ Resend Test Email - License Management System',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
          <h2 style="color: #10b981;">✅ Resend Email Working!</h2>
          <p>This email was sent using <strong>Resend</strong> - a professional email delivery service.</p>
          <p><strong>Why Resend?</strong> Resend provides authenticated email delivery that ensures your emails reach all domains including cybaemtech.com</p>
          <hr style="border: 1px solid #e5e7eb; margin: 20px 0;" />
          <p style="color: #6b7280; font-size: 14px;">
            <strong>Delivery Details:</strong><br />
            Sent from: ${fromEmail || 'onboarding@resend.dev'}<br />
            Sent at: ${new Date().toISOString()}<br />
            Service: Resend (Authenticated)
          </p>
        </div>
      `,
      text: `✅ Resend Email Working!\n\nThis email was sent using Resend - a professional email delivery service.\n\nWhy Resend? Resend provides authenticated email delivery that ensures your emails reach all domains including cybaemtech.com\n\nSent from: ${fromEmail || 'onboarding@resend.dev'}\nSent at: ${new Date().toISOString()}\nService: Resend (Authenticated)`,
      replyTo: 'Accounts@cybaemtech.com'
    });

    if (result.error) {
      console.error('❌ Resend error:', result.error);
      return res.status(500).json({
        success: false,
        error: 'Resend API error',
        message: result.error.message,
        hint: 'Check Resend dashboard for more details'
      });
    }

    console.log('✅ Resend test email sent successfully. ID:', result.data?.id);

    res.json({
      success: true,
      message: 'Resend test email sent successfully! Check your inbox (including spam folder).',
      details: {
        emailId: result.data?.id,
        from: fromEmail || 'onboarding@resend.dev',
        to: testEmail,
        timestamp: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('❌ Resend test failed:', error);
    
    res.status(500).json({
      success: false,
      error: 'Failed to send Resend test email',
      message: error instanceof Error ? error.message : 'Unknown error',
      hint: 'Make sure Resend connection is properly configured'
    });
  }
});

// POST /api/notifications/test-hybrid
// Test hybrid email routing (corporate emails via Resend, Gmail via ReplitMail)
router.post('/test-hybrid', async (req: Request, res: Response) => {
  try {
    const { corporateEmail, gmailEmail } = req.body;
    
    if (!corporateEmail && !gmailEmail) {
      return res.status(400).json({
        success: false,
        error: 'Please provide at least one email (corporateEmail or gmailEmail)'
      });
    }

    console.log('🧪 Testing Hybrid Email Routing...');
    console.log(`  Corporate: ${corporateEmail || 'not provided'}`);
    console.log(`  Gmail: ${gmailEmail || 'not provided'}`);

    const recipients: string[] = [];
    if (corporateEmail) recipients.push(corporateEmail);
    if (gmailEmail) recipients.push(gmailEmail);

    const corporateEmails = recipients.filter(email => email.toLowerCase().includes('@cybaemtech.com'));
    const gmailEmails = recipients.filter(email => !email.toLowerCase().includes('@cybaemtech.com'));

    let allAccepted: string[] = [];
    let allRejected: string[] = [];
    const results: any = {};

    // Test corporate emails via Resend
    if (corporateEmails.length > 0) {
      console.log(`📤 Testing CORPORATE emails via Resend: ${corporateEmails.join(', ')}`);
      try {
        const { getUncachableResendClient } = await import('../lib/resendClient');
        const { client, fromEmail } = await getUncachableResendClient();
        
        for (const email of corporateEmails) {
          try {
            const result = await client.emails.send({
              from: 'CybaemTech License System <onboarding@resend.dev>',
              to: [email],
              subject: '🧪 Hybrid Email Test - Corporate Email via Resend',
              html: `
                <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
                  <h2 style="color: #10b981;">✅ Corporate Email Delivery Working!</h2>
                  <p>This email was successfully sent to your corporate email address using <strong>Resend</strong>.</p>
                  <p><strong>Why this matters:</strong> Corporate email servers often block services like ReplitMail, but Resend provides authenticated email delivery that ensures your license expiration notifications reach you reliably.</p>
                  <hr style="border: 1px solid #e5e7eb; margin: 20px 0;" />
                  <p style="color: #6b7280; font-size: 14px;">
                    <strong>Delivery Method:</strong> Resend (Professional Email Service)<br />
                    <strong>From:</strong> ${fromEmail || 'onboarding@resend.dev'}<br />
                    <strong>To:</strong> ${email}<br />
                    <strong>Sent At:</strong> ${new Date().toISOString()}
                  </p>
                </div>
              `,
              text: `✅ Corporate Email Delivery Working!\n\nThis email was successfully sent to your corporate email address using Resend.\n\nDelivery Method: Resend (Professional Email Service)\nFrom: ${fromEmail || 'onboarding@resend.dev'}\nTo: ${email}\nSent At: ${new Date().toISOString()}`,
              replyTo: 'Accounts@cybaemtech.com'
            });

            if (result.error) {
              console.error(`❌ Resend error for ${email}:`, result.error.message);
              allRejected.push(email);
              results[email] = { service: 'Resend', status: 'failed', error: result.error.message };
            } else {
              console.log(`✅ Sent to ${email} via Resend (ID: ${result.data?.id})`);
              allAccepted.push(email);
              results[email] = { service: 'Resend', status: 'success', emailId: result.data?.id };
            }
          } catch (err) {
            const errMsg = err instanceof Error ? err.message : 'Unknown error';
            console.error(`❌ Failed to send to ${email}:`, errMsg);
            allRejected.push(email);
            results[email] = { service: 'Resend', status: 'failed', error: errMsg };
          }
        }
      } catch (resendError) {
        const errMsg = resendError instanceof Error ? resendError.message : 'Unknown error';
        console.error(`❌ Resend client error:`, errMsg);
        corporateEmails.forEach(email => {
          allRejected.push(email);
          results[email] = { service: 'Resend', status: 'failed', error: errMsg };
        });
      }
    }

    // Test Gmail emails via ReplitMail
    if (gmailEmails.length > 0) {
      console.log(`📤 Testing GMAIL emails via ReplitMail: ${gmailEmails.join(', ')}`);
      try {
        const { sendEmail } = await import('../../src/utils/replitmail');
        
        const result = await sendEmail({
          from: 'CybaemTech License System <noreply@replitmail.com>',
          to: gmailEmails,
          subject: '🧪 Hybrid Email Test - Gmail via ReplitMail',
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
              <h2 style="color: #4f46e5;">✅ Gmail Delivery Working!</h2>
              <p>This email was successfully sent to your Gmail address using <strong>ReplitMail</strong>.</p>
              <p><strong>Why this matters:</strong> ReplitMail works great for Gmail addresses and provides reliable delivery for your license expiration notifications.</p>
              <hr style="border: 1px solid #e5e7eb; margin: 20px 0;" />
              <p style="color: #6b7280; font-size: 14px;">
                <strong>Delivery Method:</strong> ReplitMail<br />
                <strong>To:</strong> ${gmailEmails.join(', ')}<br />
                <strong>Sent At:</strong> ${new Date().toISOString()}
              </p>
            </div>
          `,
          text: `✅ Gmail Delivery Working!\n\nThis email was successfully sent to your Gmail address using ReplitMail.\n\nDelivery Method: ReplitMail\nTo: ${gmailEmails.join(', ')}\nSent At: ${new Date().toISOString()}`,
          replyTo: 'Accounts@cybaemtech.com'
        });

        console.log(`✅ ReplitMail result:`, {
          messageId: result.messageId,
          accepted: result.accepted,
          rejected: result.rejected || []
        });

        gmailEmails.forEach(email => {
          if (result.accepted.includes(email)) {
            allAccepted.push(email);
            results[email] = { service: 'ReplitMail', status: 'success', messageId: result.messageId };
          } else {
            allRejected.push(email);
            results[email] = { service: 'ReplitMail', status: 'failed', error: 'Not in accepted list' };
          }
        });
      } catch (replitMailError) {
        const errMsg = replitMailError instanceof Error ? replitMailError.message : 'Unknown error';
        console.error(`❌ ReplitMail error:`, errMsg);
        gmailEmails.forEach(email => {
          allRejected.push(email);
          results[email] = { service: 'ReplitMail', status: 'failed', error: errMsg };
        });
      }
    }

    console.log(`✅ Hybrid Email Test Complete`);
    console.log(`   Accepted: ${allAccepted.join(', ')}`);
    if (allRejected.length > 0) {
      console.log(`   Rejected: ${allRejected.join(', ')}`);
    }

    res.json({
      success: allAccepted.length > 0,
      message: `Tested ${recipients.length} email(s)`,
      accepted: allAccepted,
      rejected: allRejected,
      details: results,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('❌ Hybrid email test failed:', error);
    
    res.status(500).json({
      success: false,
      error: 'Failed to test hybrid email routing',
      message: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

export default router;
