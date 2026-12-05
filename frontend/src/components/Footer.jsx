import Brand from './Brand';
import { Link } from 'react-router-dom';

const Footer = () => (
  <footer className="footer">
    <div className="container footer-inner">
      <Brand />
      <p className="muted footer-text">
        Tiny tech for big ideas. Built by Muhammad Talha for Web Engineering (OEL).
      </p>
      <Link to="/track" className="link-btn">Track order</Link>
      <span className="badge">
        <span className="dot pulse-dot" /> All systems online
      </span>
    </div>
  </footer>
);

export default Footer;