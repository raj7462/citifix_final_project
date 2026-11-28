import { env } from '../config/env.js';
import { complaintCode as formatCode } from './code.js';
import { buildHistory } from './serialize.js';

const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';

const postEmail = async (payload) => {
  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey) throw new Error('Email service is not configured.');
  const response = await fetch(BREVO_API_URL, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json', 'api-key': apiKey },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    let detail = `Brevo API error (${response.status})`;
    try {
      detail = (await response.json()).message || detail;
    } catch {
      // keep default
    }
    throw new Error(detail);
  }
  return response.json();
};

const escapeHtml = (str = '') =>
  String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const formatDate = (val) => {
  if (!val) return 'N/A';
  return new Date(val).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
};

/**
 * Send a 6-digit OTP verification email via Brevo Transactional Email API v3.
 */
export const sendOtpEmail = async ({ toEmail, toName, otp, expiresMinutes = 10, purpose = 'verify' }) => {
  if (!process.env.BREVO_API_KEY && !env.isProd) {
    // Development only: no email provider configured, so show the code in the server console.
    console.log(`[Email:dev] ${purpose} code for ${toEmail}: ${otp}`);
    return { messageId: 'dev-console' };
  }
  const heading = purpose === 'reset' ? 'Reset your password' : 'Verify your email address';
  const action = purpose === 'reset' ? 'reset your City Fix password' : 'activate your City Fix account';

  const senderEmail = process.env.BREVO_SENDER_EMAIL || 'noreply@cityfix.in';
  const senderName = process.env.BREVO_SENDER_NAME || 'City Fix Portal';

  const htmlContent = `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 520px; margin: 0 auto; background: #FAF6ED; border: 1px solid #DCE3DD; border-radius: 16px; overflow: hidden;">
      <div style="background: #123129; padding: 24px 28px; color: #FAF6ED;">
        <div style="font-size: 12px; letter-spacing: 0.14em; text-transform: uppercase; color: #F2A77A; font-weight: 700;">
          City Fix · Citizen Grievance Portal
        </div>
        <h1 style="margin: 8px 0 0; font-size: 22px; font-weight: 600; color: #FFFFFF;">
          ${heading}
        </h1>
      </div>
      <div style="padding: 28px; color: #17261F; line-height: 1.6;">
        <p style="margin: 0 0 14px;">Hello <strong>${escapeHtml(toName || 'Citizen')}</strong>,</p>
        <p style="margin: 0 0 20px;">
          Use the 6-digit verification code below to ${action}. This code is valid for <strong>${expiresMinutes} minutes</strong>.
        </p>
        <div style="background: #FFFFFF; border: 2px dashed #C4622D; border-radius: 12px; padding: 18px; text-align: center; margin: 0 0 20px;">
          <span style="font-family: 'Courier New', monospace; font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #123129;">
            ${escapeHtml(otp)}
          </span>
        </div>
        <p style="margin: 0; font-size: 13.5px; color: #4E5E55;">
          If you did not request this verification code, you can safely ignore this email.
        </p>
      </div>
      <div style="background: #E4EEE6; padding: 14px 28px; font-size: 12px; color: #4E5E55; text-align: center;">
        City Fix Portal · Built by team localhost:005
      </div>
    </div>
  `;

  const textContent = [
    `Hello ${toName || 'Citizen'},`,
    '',
    `Use this code to ${action}: ${otp}`,
    `This code expires in ${expiresMinutes} minutes.`,
    '',
    'If you did not request this code, please ignore this email.',
  ].join('\n');

  return postEmail({
    sender: { name: senderName, email: senderEmail },
    to: [{ email: toEmail, name: toName || toEmail }],
    subject: purpose === 'reset' ? `${otp} is your City Fix password reset code` : `${otp} is your City Fix verification code`,
    htmlContent,
    textContent,
  });
};

/**
 * Automatically forward an unresolved escalated complaint to Higher Authority via Brevo API v3.
 */
export const sendHigherAuthorityEscalationEmail = async ({
  complaint,
  higherAuthorityName,
  higherAuthorityEmail,
  citizenUser,
}) => {
  const senderEmail = process.env.BREVO_SENDER_EMAIL || 'noreply@cityfix.in';
  const senderName = process.env.BREVO_SENDER_NAME || 'City Fix Accountability System';
  const clientUrl = (process.env.CLIENT_URL || 'http://localhost:5173').split(',')[0].trim();

  const code = formatCode(complaint);
  const supporterCount = complaint.supporters?.length || 1;
  const citizenName = citizenUser?.username || 'Registered Citizen';
  const citizenContact = [citizenUser?.email, citizenUser?.phone].filter(Boolean).join(' · ') || 'On file in portal';

  const hasCoords =
    complaint.coordinates &&
    Number.isFinite(complaint.coordinates.lat) &&
    Number.isFinite(complaint.coordinates.lng);
  const mapsUrl = hasCoords
    ? `https://www.google.com/maps?q=${complaint.coordinates.lat},${complaint.coordinates.lng}`
    : '';

  // Audit history plus conversation, in time order.
  const record = typeof complaint.toObject === 'function' ? complaint.toObject() : complaint;
  const timeline = [
    ...buildHistory(record).map((e) => ({ authorName: e.actorName, authorRole: e.actorKind || e.actorRole, message: e.message, createdAt: e.at })),
    ...(record.thread || []).filter((t) => t.authorRole !== 'system'),
  ].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  const threadRows = timeline
    .map(
      (entry) => `
      <tr>
        <td style="padding: 8px 10px; border-bottom: 1px solid #E4EEE6; font-size: 12px; color: #4E5E55; white-space: nowrap;">
          ${escapeHtml(formatDate(entry.createdAt))}
        </td>
        <td style="padding: 8px 10px; border-bottom: 1px solid #E4EEE6; font-size: 12.5px; font-weight: 700; color: #123129;">
          ${escapeHtml(entry.authorName)} <span style="font-weight: 400; color: #4E5E55;">(${escapeHtml(entry.authorRole)})</span>
        </td>
        <td style="padding: 8px 10px; border-bottom: 1px solid #E4EEE6; font-size: 13px; color: #17261F;">
          ${escapeHtml(entry.message)}
        </td>
      </tr>`
    )
    .join('');

  const htmlContent = `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 660px; margin: 0 auto; background: #FAF6ED; border: 1px solid #DCE3DD; border-radius: 18px; overflow: hidden;">
      <div style="background: #7A2E12; padding: 22px 28px; color: #FFFFFF;">
        <div style="font-size: 11px; letter-spacing: 0.16em; text-transform: uppercase; color: #F8E5D8; font-weight: 700;">
          URGENT HIGHER AUTHORITY ESCALATION · SLA BREACH NOTICE
        </div>
        <h1 style="margin: 8px 0 4px; font-size: 22px; font-weight: 700; color: #FFFFFF;">
          [${escapeHtml(code)}] ${escapeHtml(complaint.title)}
        </h1>
        <p style="margin: 0; font-size: 13.5px; color: #F8E5D8;">
          Unresolved by both primary department (${escapeHtml(complaint.routedDepartment)}) and community escalation responders.
        </p>
      </div>

      <div style="padding: 24px 28px; color: #17261F; line-height: 1.55;">
        <p style="margin: 0 0 14px;">
          Dear <strong>${escapeHtml(higherAuthorityName)}</strong>,
        </p>
        <p style="margin: 0 0 18px;">
          This civic grievance has exceeded both its primary departmental resolution timer and its secondary Escalation Box window without a verified fix. Per the City Fix accountability protocol, this case is now officially escalated to your office for immediate executive intervention.
        </p>

        <table style="width: 100%; border-collapse: collapse; background: #FFFFFF; border-radius: 12px; overflow: hidden; border: 1px solid #DCE3DD; margin-bottom: 18px;">
          <tr>
            <td style="padding: 10px 14px; border-bottom: 1px solid #E4EEE6; font-weight: 700; color: #123129; width: 34%;">Complaint ID</td>
            <td style="padding: 10px 14px; border-bottom: 1px solid #E4EEE6; font-family: monospace; font-weight: 700;">${escapeHtml(code)}</td>
          </tr>
          <tr>
            <td style="padding: 10px 14px; border-bottom: 1px solid #E4EEE6; font-weight: 700; color: #123129;">Category</td>
            <td style="padding: 10px 14px; border-bottom: 1px solid #E4EEE6;">${escapeHtml(complaint.category)}</td>
          </tr>
          <tr>
            <td style="padding: 10px 14px; border-bottom: 1px solid #E4EEE6; font-weight: 700; color: #123129;">Location / Ward</td>
            <td style="padding: 10px 14px; border-bottom: 1px solid #E4EEE6;">
              ${escapeHtml(complaint.landmark ? `${complaint.landmark}, ` : '')}${escapeHtml(complaint.locality)}
              ${hasCoords ? ` (<a href="${mapsUrl}" style="color: #A24E1F;">${complaint.coordinates.lat.toFixed(5)}, ${complaint.coordinates.lng.toFixed(5)}</a>)` : ''}
            </td>
          </tr>
          <tr>
            <td style="padding: 10px 14px; border-bottom: 1px solid #E4EEE6; font-weight: 700; color: #123129;">Assigned Department</td>
            <td style="padding: 10px 14px; border-bottom: 1px solid #E4EEE6;">${escapeHtml(complaint.routedDepartment)}</td>
          </tr>
          <tr>
            <td style="padding: 10px 14px; border-bottom: 1px solid #E4EEE6; font-weight: 700; color: #123129;">Filed By</td>
            <td style="padding: 10px 14px; border-bottom: 1px solid #E4EEE6;">${escapeHtml(citizenName)} (${escapeHtml(citizenContact)})</td>
          </tr>
          <tr>
            <td style="padding: 10px 14px; border-bottom: 1px solid #E4EEE6; font-weight: 700; color: #123129;">Citizens Affected</td>
            <td style="padding: 10px 14px; border-bottom: 1px solid #E4EEE6;"><strong>${supporterCount}</strong> resident(s)</td>
          </tr>
          <tr>
            <td style="padding: 10px 14px; border-bottom: 1px solid #E4EEE6; font-weight: 700; color: #123129;">Registered On</td>
            <td style="padding: 10px 14px; border-bottom: 1px solid #E4EEE6;">${escapeHtml(formatDate(complaint.createdAt))}</td>
          </tr>
          <tr>
            <td style="padding: 10px 14px; font-weight: 700; color: #123129;">Escalated On</td>
            <td style="padding: 10px 14px;">${escapeHtml(formatDate(complaint.escalatedAt || complaint.escalationDeadline))}</td>
          </tr>
        </table>

        <div style="background: #FFFFFF; border-left: 4px solid #C4622D; padding: 14px 16px; border-radius: 0 10px 10px 0; margin-bottom: 18px;">
          <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #A24E1F; margin-bottom: 4px;">
            Issue Description
          </div>
          <p style="margin: 0; font-size: 14.5px; color: #17261F;">${escapeHtml(complaint.description)}</p>
        </div>

        <h3 style="margin: 0 0 8px; font-size: 15px; color: #123129;">Audit &amp; Activity Log</h3>
        <table style="width: 100%; border-collapse: collapse; background: #FFFFFF; border: 1px solid #DCE3DD; border-radius: 10px; overflow: hidden; margin-bottom: 20px;">
          <thead>
            <tr style="background: #E4EEE6; text-align: left;">
              <th style="padding: 8px 10px; font-size: 11px; color: #123129;">Time</th>
              <th style="padding: 8px 10px; font-size: 11px; color: #123129;">Actor</th>
              <th style="padding: 8px 10px; font-size: 11px; color: #123129;">Record</th>
            </tr>
          </thead>
          <tbody>${threadRows}</tbody>
        </table>

        <div style="text-align: center; margin: 22px 0 8px;">
          <a href="${clientUrl}/dashboard" style="display: inline-block; background: #123129; color: #FAF6ED; text-decoration: none; font-weight: 700; padding: 12px 24px; border-radius: 999px; font-size: 14px;">
            Open Complaint in City Fix Portal
          </a>
        </div>
      </div>

      <div style="background: #E4EEE6; padding: 14px 28px; font-size: 12px; color: #4E5E55; text-align: center;">
        Automated Civic Accountability Dispatch · City Fix Citizen Grievance Portal
      </div>
    </div>
  `;

  const textContent = [
    `URGENT HIGHER AUTHORITY ESCALATION: [${code}] ${complaint.title}`,
    `Dear ${higherAuthorityName},`,
    '',
    `This complaint in ${complaint.locality} (${complaint.category}) has expired past both its primary department SLA (${complaint.routedDepartment}) and its Escalation Box window without a verified fix.`,
    '',
    `Complaint ID: ${code}`,
    `Location: ${complaint.landmark ? complaint.landmark + ', ' : ''}${complaint.locality}`,
    `Filed By: ${citizenName} (${citizenContact})`,
    `Supporters: ${supporterCount}`,
    `Registered On: ${formatDate(complaint.createdAt)}`,
    `Description: ${complaint.description}`,
    '',
    `Inspect and resolve on City Fix Portal: ${clientUrl}/dashboard`,
  ].join('\n');

  const ccRecipients = [];
  if (citizenUser?.email && citizenUser.email !== higherAuthorityEmail) {
    ccRecipients.push({ email: citizenUser.email, name: citizenName });
  }

  const payload = {
    sender: { name: senderName, email: senderEmail },
    to: [{ email: higherAuthorityEmail, name: higherAuthorityName }],
    subject: `[URGENT ESCALATION · ${code}] Unresolved Civic Complaint in ${complaint.locality}: ${complaint.title}`,
    htmlContent,
    textContent,
  };

  if (ccRecipients.length > 0) {
    payload.cc = ccRecipients;
  }

  return postEmail(payload);
};
