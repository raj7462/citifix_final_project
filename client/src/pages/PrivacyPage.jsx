import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import '../styles/privacy.css';

const UPDATED = '28 November 2026';

const Section = ({ id, title, children }) => (
  <article id={id} className="policy-card">
    <h2>{title}</h2>
    {children}
  </article>
);

const SECTIONS = [
  ['collect', 'Information we collect'], ['use', 'How we use it'], ['storage', 'Storage and security'],
  ['cookies', 'Cookies and on-device storage'], ['third', 'Third-party services'], ['sharing', 'Data sharing'],
  ['rights', 'Your rights'], ['law', 'Indian data protection law'], ['contact', 'Contact'],
];

export default function PrivacyPage({ onOpenReportIssue }) {
  useEffect(() => {
    window.scrollTo(0, 0);
    const before = document.title;
    document.title = 'Privacy Policy · City Fix';
    return () => { document.title = before; };
  }, []);

  return (
    <div className="policy">
      <header className="policy-hero">
        <div className="policy-wrap">
          <p className="eyebrow">City Fix</p>
          <h1>Privacy Policy</h1>
          <p>What this portal collects, why, who can see it, and the choices you have. Last updated {UPDATED}.</p>
        </div>
      </header>
      <div className="policy-wrap">
        <nav className="policy-toc" aria-label="Sections">
          {SECTIONS.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
        </nav>

        <Section id="collect" title="Information we collect">
          <ul>
            <li><b>Account details:</b> username, email address, mobile number, primary locality, role, and a password (stored only as a one-way hash).</li>
            <li><b>Responder verification:</b> department and badge ID for authorities; volunteer type and organisation name for volunteers, NGOs and brands; and the ID badge or certificate you upload.</li>
            <li><b>Complaints:</b> title, description, category, locality, landmark, tags, photos, and the map or GPS location if you choose to give it.</li>
            <li><b>Activity:</b> thread messages, acceptances, resolutions, ratings, feedback, votes, bookmarks, notification settings, broadcasts, a drawn service area, and a time-stamped history of every complaint.</li>
            <li><b>Portal issue reports:</b> your description, device details, optional screenshot and the contact you enter.</li>
            <li><b>Technical data:</b> IP address and request details processed by our server and hosting providers for security, rate limiting and troubleshooting.</li>
          </ul>
        </Section>

        <Section id="use" title="How we use it">
          <ul>
            <li>To register and route complaints, run their timers, and show their progress.</li>
            <li>To verify your email, reset your password, and approve responder accounts.</li>
            <li>To send alerts, broadcasts and escalation emails.</li>
            <li>To compute locality, area and responder statistics.</li>
            <li>To keep the portal secure and prevent misuse and duplicate reports.</li>
          </ul>
          <p>We do not sell personal data and the portal shows no advertising.</p>
        </Section>

        <Section id="storage" title="Storage and security">
          <ul>
            <li>Records are stored in a MongoDB database; uploaded images and documents are stored with Cloudinary or on the application server, depending on configuration.</li>
            <li>Passwords and one-time codes are hashed. Sign-in uses time-limited tokens, and access is restricted by role, approval status and area.</li>
            <li>Verification documents are not published and are available only to you through authorised access and to administrators.</li>
            <li>Complaint history cannot be edited through the application.</li>
            <li>Data is kept while your account or the related public grievance record is needed, or as long as the law requires. No automatic deletion schedule is applied at present.</li>
          </ul>
          <p>No system is completely secure. Tell us promptly if you believe your account has been misused.</p>
        </Section>

        <Section id="cookies" title="Cookies and on-device storage">
          <p>City Fix does not set advertising or analytics cookies. To work, it uses storage on your device:</p>
          <ul>
            <li><b>Local storage</b> for your sign-in token and basic profile.</li>
            <li><b>IndexedDB</b> for reports waiting to be sent while offline, and a saved copy of your dashboard.</li>
            <li><b>Service worker cache</b> so the app loads quickly and can open without a connection.</li>
          </ul>
          <p>Signing out removes the token and profile. You can clear the rest from your browser’s site settings. Third-party services below may apply their own cookies or logs.</p>
        </Section>

        <Section id="third" title="Third-party services">
          <ul>
            <li><b>Brevo:</b> delivers verification, password and escalation emails.</li>
            <li><b>Cloudinary:</b> stores uploaded files when enabled.</li>
            <li><b>MongoDB database hosting</b> (for example MongoDB Atlas), and <b>Render</b> and <b>Vercel</b> for application hosting, as deployed.</li>
            <li><b>OpenStreetMap and Nominatim:</b> map tiles, address search and turning coordinates into an address. Your browser sends them the map area or the location you search or pin.</li>
            <li><b>Google Fonts:</b> loads typefaces. <b>Google Maps:</b> opens only when you follow a map link.</li>
          </ul>
          <p>Some of these providers may process data outside India.</p>
        </Section>

        <Section id="sharing" title="Data sharing">
          <ul>
            <li><b>Complaints are visible to others.</b> Titles, descriptions, photos, locations, thread messages, history, and the names of people who file, accept or resolve them can be viewed on the portal. Do not include private information you do not want seen.</li>
            <li><b>Higher authority escalation:</b> when a complaint is forwarded after its timers expire, the email includes the complaint and the filer’s username, email address and phone number, with a copy to the filer.</li>
            <li><b>Administrators</b> can see account details and verification documents to approve and manage accounts.</li>
            <li><b>Service providers</b> receive what they need to provide their service.</li>
            <li><b>Legal requirements:</b> data may be disclosed where law, a court or an authorised agency requires it.</li>
          </ul>
        </Section>

        <Section id="rights" title="Your rights">
          <p>You may ask to:</p>
          <ul>
            <li>know what personal data we hold about you and how it is used;</li>
            <li>correct, complete or update it;</li>
            <li>erase it, or withdraw consent, subject to records that must be kept by law or for a public grievance history;</li>
            <li>raise a grievance and get a response; and</li>
            <li>nominate another person to exercise your rights if you die or become incapacitated.</li>
          </ul>
          <p>You can change your password, locality (within the portal limit) and notification settings in your dashboard. For other requests, use the contact options below.</p>
        </Section>

        <Section id="law" title="Indian data protection law">
          <p>We aim to handle personal data in line with the Information Technology Act, 2000 and its rules, and the Digital Personal Data Protection Act, 2023 with the Digital Personal Data Protection Rules, 2025.</p>
          <ul>
            <li>The 2025 Rules were notified in November 2025 and take effect in phases. The main obligations on organisations that handle personal data apply from May 2027; until then, Section 43A of the IT Act and the 2011 sensitive personal data rules continue to apply.</li>
            <li>We seek to collect only what is needed, use it for the purposes above, protect it, and respond to personal data breaches, including reporting to CERT-In and, once applicable, to the Data Protection Board of India and affected people.</li>
            <li>The Act requires verifiable parental consent for anyone under 18. The portal is intended for adults.</li>
            <li>After raising a grievance with us, you may approach the Data Protection Board of India once its complaint process applies to your request.</li>
          </ul>
        </Section>

        <Section id="contact" title="Contact">
          <p>For privacy questions, requests or grievances:</p>
          <ul>
            <li>
              <button type="button" className="policy-link" onClick={onOpenReportIssue}>Send a report through the portal form</button> and include a way to reach you.
            </li>
            <li><a href="https://www.instagram.com/city__fix/" target="_blank" rel="noopener noreferrer">Instagram: @city__fix</a></li>
            <li><a href="https://x.com/city__fix" target="_blank" rel="noopener noreferrer">X: @city__fix</a></li>
          </ul>
          <p>Please do not send passwords or identity numbers through social media. We will update this page when our practices change.</p>
        </Section>

        <p className="policy-back"><Link to="/">← Back to City Fix</Link></p>
      </div>
    </div>
  );
}
