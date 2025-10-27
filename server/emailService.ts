import fetch from 'node-fetch';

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

interface NotificationSettings {
  email_notifications_enabled: boolean;
  notification_days: number[];
  notification_time: string;
  timezone: string;
}

export class EmailService {
  private apiBaseUrl: string;
  private adminEmail: string;

  constructor(apiBaseUrl: string = 'http://localhost:8000', adminEmail: string = 'admin@company.com') {
    this.apiBaseUrl = apiBaseUrl;
    this.adminEmail = adminEmail;
  }

  async checkAndSendNotifications(): Promise<{
    success: boolean;
    emailsSent: number;
    errors: string[];
    message: string;
  }> {
    console.log('🔍 Checking for expiring licenses...');
    
    try {
      // Get notification settings
      const settings = await this.getNotificationSettings();
      
      if (!settings.email_notifications_enabled) {
        console.log('📧 Email notifications are disabled');
        return {
          success: true,
          emailsSent: 0,
          errors: [],
          message: 'Email notifications are disabled'
        };
      }

      // Get licenses
      const licenses = await this.getLicenses();
      
      if (!licenses || licenses.length === 0) {
        console.log('📝 No licenses found');
        return {
          success: true,
          emailsSent: 0,
          errors: [],
          message: 'No licenses to check'
        };
      }

      console.log(`📊 Found ${licenses.length} licenses to check`);

      // Check each license and send notifications
      let emailsSent = 0;
      const errors: string[] = [];
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      for (const license of licenses) {
        try {
          const expiryDate = new Date(license.expiration_date);
          expiryDate.setHours(0, 0, 0, 0);
          
          const daysUntilExpiry = Math.ceil((expiryDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
          
          // Check if we should send notification for this license
          if (settings.notification_days.includes(daysUntilExpiry)) {
            console.log(`📧 Sending notification for ${license.tool_name} (${daysUntilExpiry} days until expiry)`);
            
            // Check if already sent today
            const alreadySent = await this.checkIfNotificationSent(license.id, daysUntilExpiry);
            
            if (!alreadySent) {
              try {
                await this.sendExpiryNotification(license, daysUntilExpiry);
                emailsSent++;
                console.log(`✅ Successfully sent and logged notification for ${license.tool_name}`);
                
                await new Promise(resolve => setTimeout(resolve, 600));
              } catch (emailError) {
                const emailErrMsg = `Failed to send email for ${license.tool_name}: ${emailError instanceof Error ? emailError.message : 'Unknown error'}`;
                console.error(`❌ ${emailErrMsg}`);
                errors.push(emailErrMsg);
              }
            } else {
              console.log(`⏭️  Notification already sent for ${license.tool_name} today`);
            }
          }
        } catch (error) {
          const errorMsg = `Failed to process license ${license.tool_name}: ${error instanceof Error ? error.message : 'Unknown error'}`;
          console.error(`❌ ${errorMsg}`);
          errors.push(errorMsg);
        }
      }

      console.log(`✅ Email check completed: Sent ${emailsSent} notifications`);

      return {
        success: true,
        emailsSent,
        errors,
        message: `Checked ${licenses.length} licenses, sent ${emailsSent} notifications`
      };

    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : 'Unknown error';
      console.error(`❌ Email check failed: ${errorMsg}`);
      return {
        success: false,
        emailsSent: 0,
        errors: [errorMsg],
        message: 'Email check failed'
      };
    }
  }

  private async getNotificationSettings(): Promise<NotificationSettings> {
    const response = await fetch(`${this.apiBaseUrl}/api/notification-settings`);
    const data = await response.json() as any;
    
    if (data.success && data.data) {
      return data.data;
    }
    
    // Return defaults if settings not found
    return {
      email_notifications_enabled: true,
      notification_days: [30, 15, 7, 1, 0],
      notification_time: '09:00',
      timezone: 'UTC'
    };
  }

  private async getLicenses(): Promise<License[]> {
    const response = await fetch(`${this.apiBaseUrl}/api/licenses`);
    const data = await response.json() as any;
    
    if (data.success && data.data) {
      return data.data;
    }
    
    return [];
  }

  private async checkIfNotificationSent(licenseId: string, daysUntilExpiry: number): Promise<boolean> {
    try {
      const notificationType = this.getNotificationType(daysUntilExpiry);
      const today = new Date().toISOString().split('T')[0];
      
      const response = await fetch(
        `${this.apiBaseUrl}/api/notifications/check-sent?license_id=${licenseId}&notification_type=${notificationType}&date=${today}`
      );
      
      // Check if response is OK and content-type is JSON
      if (!response.ok) {
        console.log(`⚠️  API returned ${response.status} when checking notification status - allowing send`);
        return false;
      }

      const contentType = response.headers.get('content-type');
      if (!contentType || !contentType.includes('application/json')) {
        console.log(`⚠️  API returned non-JSON response when checking notification status - allowing send`);
        return false;
      }
      
      const data = await response.json() as any;
      return data.sent === true;
    } catch (error) {
      console.error('Error checking notification status:', error);
      return false; // If we can't check, allow sending to be safe
    }
  }

  private async sendExpiryNotification(license: License, daysUntilExpiry: number): Promise<void> {
    const urgencyLevel = this.getUrgencyLevel(daysUntilExpiry);
    const notificationType = this.getNotificationType(daysUntilExpiry);
    
    // Generate email content
    const subject = this.generateSubject(license, daysUntilExpiry);
    const htmlBody = this.generateHtmlEmail(license, daysUntilExpiry, urgencyLevel);
    const textBody = this.generateTextEmail(license, daysUntilExpiry);

    const recipients: string[] = [];
    
    // Add client email if available
    if (license.client_email && this.isValidEmail(license.client_email)) {
      recipients.push(license.client_email);
    }
    
    // Add admin email
    if (this.isValidEmail(this.adminEmail)) {
      recipients.push(this.adminEmail);
    }

    if (recipients.length === 0) {
      throw new Error('No valid email recipients found');
    }

    let allAccepted: string[] = [];
    let allRejected: string[] = [];

    // PRIMARY: Try to send via SMTP first (company email server - best for inbox delivery)
    console.log(`📤 Attempting to send via SMTP to: ${recipients.join(', ')}`);
    let smtpFailed = false;
    
    try {
      const { SMTPEmailService } = await import('./lib/smtpEmailService');
      const smtpService = new SMTPEmailService(this.adminEmail);
      
      if (smtpService.isConfigured()) {
        const result = await smtpService.sendExpiryEmail(recipients, subject, htmlBody, textBody);
        allAccepted.push(...result.accepted);
        allRejected.push(...result.rejected);
        console.log(`✅ SMTP email sent: ${result.accepted.length} accepted, ${result.rejected.length} rejected`);
      } else {
        console.warn('⚠️  SMTP not configured, will try fallback methods');
        smtpFailed = true;
      }
    } catch (smtpError) {
      console.error(`❌ SMTP sending failed:`, smtpError);
      smtpFailed = true;
    }

    // FALLBACK 1: Try Resend for any failed emails
    if (smtpFailed || allRejected.length > 0) {
      const failedEmails = smtpFailed ? recipients : allRejected;
      console.log(`🔄 Falling back to Resend for: ${failedEmails.join(', ')}`);
      
      try {
        const { getUncachableResendClient } = await import('./lib/resendClient');
        const { client, fromEmail } = await getUncachableResendClient();
        
        for (const email of failedEmails) {
          try {
            const result = await client.emails.send({
              from: 'CybaemTech License System <onboarding@resend.dev>',
              to: [email],
              subject: subject,
              html: htmlBody,
              text: textBody,
              replyTo: 'Accounts@cybaemtech.com'
            });

            if (result.error) {
              console.error(`❌ Resend error for ${email}:`, result.error.message);
              if (!smtpFailed) allRejected.push(email);
            } else {
              console.log(`✅ Sent to ${email} via Resend (ID: ${result.data?.id})`);
              if (smtpFailed) {
                allAccepted.push(email);
              } else {
                allRejected = allRejected.filter(e => e !== email);
                allAccepted.push(email);
              }
            }
          } catch (err) {
            console.error(`❌ Resend failed for ${email}:`, err);
          }
          
          await new Promise(resolve => setTimeout(resolve, 500));
        }
      } catch (resendError) {
        console.error(`❌ Resend client error:`, resendError);
      }
    }

    // FALLBACK 2: Try ReplitMail for any still-failed emails
    const stillFailed = smtpFailed ? recipients.filter(e => !allAccepted.includes(e)) : allRejected;
    if (stillFailed.length > 0) {
      console.log(`🔄 Final fallback to ReplitMail for: ${stillFailed.join(', ')}`);
      
      try {
        const { sendEmail } = await import('../src/utils/replitmail');
        
        const result = await sendEmail({
          from: 'CybaemTech License System <noreply@replitmail.com>',
          to: stillFailed,
          subject: subject,
          html: htmlBody,
          text: textBody,
          replyTo: 'Accounts@cybaemtech.com'
        });

        console.log(`✅ ReplitMail result:`, {
          messageId: result.messageId,
          accepted: result.accepted,
          rejected: result.rejected || []
        });

        const replitAccepted = result.accepted || [];
        allRejected = allRejected.filter(email => !replitAccepted.includes(email));
        allAccepted.push(...replitAccepted.filter(e => !allAccepted.includes(e)));
      } catch (replitMailError) {
        console.error(`❌ ReplitMail fallback also failed:`, replitMailError);
      }
    }

    console.log(`📧 Email Summary:`);
    console.log(`   ✅ Successfully sent: ${allAccepted.join(', ')}`);
    if (allRejected.length > 0) {
      console.log(`   ❌ Failed: ${allRejected.join(', ')}`);
    }

    // Log notification in database (log all attempted recipients)
    await this.logNotification(license.id, notificationType, recipients, subject);
  }

  private async logNotification(licenseId: string, notificationType: string, recipients: string[], subject: string): Promise<void> {
    try {
      await fetch(`${this.apiBaseUrl}/api/notifications/log`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          license_id: licenseId,
          notification_type: notificationType,
          recipients: recipients.join(','),
          email_subject: subject,
          email_status: 'sent',
          email_sent_at: new Date().toISOString()
        })
      });
    } catch (error) {
      console.error('Failed to log notification:', error);
    }
  }

  private getNotificationType(days: number): string {
    if (days < 0) return 'expired';
    if (days === 0) return '0_days';
    if (days === 1) return '1_day';
    return `${days}_days`;
  }

  private getUrgencyLevel(days: number): string {
    if (days <= 0) return 'critical';
    if (days <= 5) return 'high';
    if (days <= 15) return 'medium';
    return 'low';
  }

  private generateSubject(license: License, daysUntilExpiry: number): string {
    if (daysUntilExpiry <= 0) {
      return `🚨 URGENT: ${license.tool_name} License Expired`;
    } else if (daysUntilExpiry === 1) {
      return `⚠️ CRITICAL: ${license.tool_name} License Expires Tomorrow`;
    } else {
      return `📋 ${license.tool_name} License Expires in ${daysUntilExpiry} Days`;
    }
  }

  private generateHtmlEmail(license: License, daysUntilExpiry: number, urgencyLevel: string): string {
    const urgencyColors = {
      critical: '#dc2626',
      high: '#ea580c',
      medium: '#f59e0b',
      low: '#3b82f6'
    };

    const urgencyEmojis = {
      critical: '🚨',
      high: '⚠️',
      medium: '📋',
      low: '📌'
    };

    const color = urgencyColors[urgencyLevel as keyof typeof urgencyColors];
    const emoji = urgencyEmojis[urgencyLevel as keyof typeof urgencyEmojis];
    const expiryDate = new Date(license.expiration_date).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });

    const purchaseDate = license.purchase_date ? new Date(license.purchase_date).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    }) : 'N/A';

    const statusMessage = daysUntilExpiry <= 0 
      ? 'License Has Expired' 
      : daysUntilExpiry === 1 
      ? 'Expires Tomorrow' 
      : `Expires in ${daysUntilExpiry} Days`;

    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>License Expiration Alert</title>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f3f4f6;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f3f4f6; padding: 40px 20px;">
    <tr>
      <td align="center">
        <table width="100%" cellpadding="0" cellspacing="0" style="max-width: 600px; background-color: white; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);">
          
          <!-- Header -->
          <tr>
            <td style="background: linear-gradient(135deg, ${color} 0%, ${color}dd 100%); padding: 40px 30px; text-align: center;">
              <div style="font-size: 48px; margin-bottom: 10px;">${emoji}</div>
              <h1 style="margin: 0; color: white; font-size: 28px; font-weight: 700; letter-spacing: -0.5px;">License Expiration Alert</h1>
              <p style="margin: 10px 0 0 0; color: rgba(255,255,255,0.9); font-size: 16px;">${statusMessage}</p>
            </td>
          </tr>

          <!-- Status Badge -->
          <tr>
            <td style="padding: 30px 30px 20px 30px;">
              <div style="display: inline-block; background-color: ${color}15; color: ${color}; padding: 8px 16px; border-radius: 20px; font-size: 14px; font-weight: 600; border: 2px solid ${color}40;">
                ${daysUntilExpiry <= 0 ? '🔴 EXPIRED' : daysUntilExpiry <= 5 ? '⚠️ URGENT' : daysUntilExpiry <= 15 ? '📋 REMINDER' : '📌 NOTICE'}
              </div>
            </td>
          </tr>

          <!-- License Details -->
          <tr>
            <td style="padding: 0 30px 30px 30px;">
              <div style="background-color: #f9fafb; border-radius: 8px; padding: 25px; border: 1px solid #e5e7eb;">
                <h2 style="margin: 0 0 20px 0; color: #111827; font-size: 20px; font-weight: 600;">License Details</h2>
                
                <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse: collapse;">
                  <tr>
                    <td style="padding: 12px 0; border-bottom: 1px solid #e5e7eb;">
                      <span style="color: #6b7280; font-size: 14px; font-weight: 500;">Software Name</span>
                    </td>
                    <td style="padding: 12px 0; text-align: right; border-bottom: 1px solid #e5e7eb;">
                      <span style="color: #111827; font-size: 15px; font-weight: 600;">${license.tool_name}</span>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding: 12px 0; border-bottom: 1px solid #e5e7eb;">
                      <span style="color: #6b7280; font-size: 14px; font-weight: 500;">Vendor</span>
                    </td>
                    <td style="padding: 12px 0; text-align: right; border-bottom: 1px solid #e5e7eb;">
                      <span style="color: #111827; font-size: 15px; font-weight: 600;">${license.vendor || 'N/A'}</span>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding: 12px 0; border-bottom: 1px solid #e5e7eb;">
                      <span style="color: #6b7280; font-size: 14px; font-weight: 500;">Client</span>
                    </td>
                    <td style="padding: 12px 0; text-align: right; border-bottom: 1px solid #e5e7eb;">
                      <span style="color: #111827; font-size: 15px; font-weight: 600;">${license.client_name}</span>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding: 12px 0; border-bottom: 1px solid #e5e7eb;">
                      <span style="color: #6b7280; font-size: 14px; font-weight: 500;">Number of Users</span>
                    </td>
                    <td style="padding: 12px 0; text-align: right; border-bottom: 1px solid #e5e7eb;">
                      <span style="color: #111827; font-size: 15px; font-weight: 600;">${license.quantity}</span>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding: 12px 0; border-bottom: 1px solid #e5e7eb;">
                      <span style="color: #6b7280; font-size: 14px; font-weight: 500;">Serial Number</span>
                    </td>
                    <td style="padding: 12px 0; text-align: right; border-bottom: 1px solid #e5e7eb;">
                      <span style="color: #111827; font-size: 13px; font-family: monospace;">${license.serial_no || 'N/A'}</span>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding: 12px 0; border-bottom: 1px solid #e5e7eb;">
                      <span style="color: #6b7280; font-size: 14px; font-weight: 500;">Purchase Date</span>
                    </td>
                    <td style="padding: 12px 0; text-align: right; border-bottom: 1px solid #e5e7eb;">
                      <span style="color: #111827; font-size: 15px;">${purchaseDate}</span>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding: 12px 0;">
                      <span style="color: #6b7280; font-size: 14px; font-weight: 500;">Expiration Date</span>
                    </td>
                    <td style="padding: 12px 0; text-align: right;">
                      <span style="color: ${color}; font-size: 16px; font-weight: 700;">${expiryDate}</span>
                    </td>
                  </tr>
                </table>
              </div>
            </td>
          </tr>

          <!-- Action Required Box -->
          <tr>
            <td style="padding: 0 30px 30px 30px;">
              <div style="background: linear-gradient(135deg, #fef3c7 0%, #fde68a 100%); border-left: 4px solid #f59e0b; border-radius: 8px; padding: 20px;">
                <div style="display: flex; align-items: center;">
                  <div style="font-size: 24px; margin-right: 12px;">⚠️</div>
                  <div>
                    <h3 style="margin: 0 0 8px 0; color: #92400e; font-size: 16px; font-weight: 700;">Action Required</h3>
                    <p style="margin: 0; color: #78350f; font-size: 14px; line-height: 1.5;">Please renew this license immediately to avoid service interruption and ensure continuous access to the software.</p>
                  </div>
                </div>
              </div>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #f9fafb; padding: 30px; text-align: center; border-top: 1px solid #e5e7eb;">
              <p style="margin: 0 0 10px 0; color: #6b7280; font-size: 13px;">This is an automated notification from</p>
              <p style="margin: 0 0 15px 0; color: #111827; font-size: 15px; font-weight: 600;">License Management System</p>
              <p style="margin: 0; color: #9ca3af; font-size: 12px;">Sent on ${new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })} at ${new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}</p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
    `.trim();
  }

  private generateTextEmail(license: License, daysUntilExpiry: number): string {
    const expiryDate = new Date(license.expiration_date).toLocaleDateString();
    
    return `
LICENSE EXPIRATION NOTICE

${daysUntilExpiry <= 0 ? 'LICENSE HAS EXPIRED' : `${daysUntilExpiry} ${daysUntilExpiry === 1 ? 'DAY' : 'DAYS'} UNTIL EXPIRATION`}

Software: ${license.tool_name}
Vendor: ${license.vendor}
Serial Number: ${license.serial_no}
Client: ${license.client_name}
Number of Licenses: ${license.quantity}
Expiration Date: ${expiryDate}

ACTION REQUIRED:
Please renew this license to avoid service interruption.

---
This is an automated notification from your License Management System.
    `.trim();
  }

  private isValidEmail(email: string): boolean {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  }
}
