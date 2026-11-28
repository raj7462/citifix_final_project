import React from 'react';
import { Link } from 'react-router-dom';

export default function Footer() {
  return (
    <footer>
      <div className="wrap">
        <strong>
          City <b>Fix</b>
        </strong>
        <span>Citizen Grievance Portal. A communication and coordination platform for civic issues.</span>
        <span>Built by team localhost:005 · MERN Stack &amp; Progressive Web App Architecture.</span>
        <span>
          <Link to="/privacy">Privacy Policy</Link> · <Link to="/admin/login">Admin Login</Link>
        </span>
      </div>
    </footer>
  );
}
