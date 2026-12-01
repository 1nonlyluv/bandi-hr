import { Link } from "react-router-dom";
import { UploadMenu } from "./UploadMenu";
import bandiLogo from "../../반디로고.png";

type Props = {
  showCalendarLink?: boolean;
  hideNav?: boolean;
  showUploadMenu?: boolean;
};

export function HeaderNav({ showCalendarLink = false, hideNav = false, showUploadMenu = false }: Props) {
  return (
    <header className={`site-header ${hideNav ? "minimal" : ""} ${showUploadMenu ? "site-header-admin" : ""}`}>
      <Link className="brand" to="/">
        <img className="brand-logo" src={bandiLogo} alt="반디 로고" />
        <span className="brand-text">반디</span>
      </Link>
      {showUploadMenu && <div className="site-header-upload"><UploadMenu /></div>}
      {!hideNav && showCalendarLink ? (
        <nav className="site-nav">
          <Link to="/calendar">월간 캘린더</Link>
        </nav>
      ) : null}
    </header>
  );
}
