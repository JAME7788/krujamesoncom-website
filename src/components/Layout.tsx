import React, { Suspense, useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Menu, X, Home, BookOpen, LogOut, Gamepad2, ClipboardCheck,
  LayoutDashboard, Library, GraduationCap, Mail, Phone, MapPin, Globe, Box, Radio,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import SearchBar from './SearchBar';
import DarkModeToggle from './DarkModeToggle';
import { isPortalNavActive } from '../data/portalDirectory';
import {
  isAdminPortalUser,
  isExternalVisitor,
  isScoreEligibleUser,
} from '../services/userAccessService';
import './Layout.css';

// Lazy-load องค์ประกอบหนักที่ยังไม่จำเป็นตอนเปิดหน้าแรก (ลด initial JS สำหรับเน็ตโรงเรียน)
const AchievementsBadge = React.lazy(() => import('./AchievementsBadge'));
const AITutor = React.lazy(() => import('./AITutor'));
const ClassroomChatWidget = React.lazy(() => import('./ClassroomChatWidget'));

interface LayoutProps {
  children: React.ReactNode;
}

const Layout: React.FC<LayoutProps> = ({ children }) => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { user, partner, logout } = useAuth();
  const location = useLocation();
  const [isContactOpen, setIsContactOpen] = useState(false);
  const [isPrivacyOpen, setIsPrivacyOpen] = useState(false);
  const [isCookieOpen, setIsCookieOpen] = useState(false);
  const isImmersive = location.pathname.startsWith('/world')
    || location.pathname === '/games/tycoon';
  const isLessonUnitPage = /^\/curriculum\/[^/]+\/unit\/\d+/.test(location.pathname);
  const isYoungPrimaryUnitPage = /^\/curriculum\/p[1-5]\/unit\/\d+/.test(location.pathname);
  const hideFloatingWidgets = isImmersive || isYoungPrimaryUnitPage || isLessonUnitPage;
  const scoreEligible = isScoreEligibleUser(user);
  const externalVisitor = isExternalVisitor(user);
  const adminUser = isAdminPortalUser(user);
  const [homeworkAlertInfo, setHomeworkAlertInfo] = useState({ missingTotal: 0, overdueCount: 0 });

  useEffect(() => {
    if (!scoreEligible || !user) return;
    let cancelled = false;
    void import('../services/homeworkService').then(({ getStudentWorkStatusOverview }) => {
      if (cancelled) return;
      try {
        const overview = getStudentWorkStatusOverview(
          user.classroom,
          user.id,
          Number(user.studentNumber) || 1,
          user.name
        );
        setHomeworkAlertInfo({
          missingTotal: overview.totalMissingCount,
          overdueCount: overview.overdueCount,
        });
      } catch {
        setHomeworkAlertInfo({ missingTotal: 0, overdueCount: 0 });
      }
    });
    return () => { cancelled = true; };
  }, [scoreEligible, user, location.pathname]);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // ดึงตารางสอนจาก Firebase แบบ dynamic หลัง first paint + ซิงค์ทุก 5 นาที
  useEffect(() => {
    let active = true;
    const syncSchedule = () => {
      void import('../data/schedule').then(({ fetchScheduleFromFirebase }) => {
        if (active) void fetchScheduleFromFirebase();
      });
    };
    const initial = window.setTimeout(syncSchedule, 200);
    const t = window.setInterval(syncSchedule, 5 * 60 * 1000);
    return () => {
      active = false;
      window.clearTimeout(initial);
      window.clearInterval(t);
    };
  }, []);

  const [prevPathname, setPrevPathname] = useState(location.pathname);

  if (location.pathname !== prevPathname) {
    setPrevPathname(location.pathname);
    setIsMenuOpen(false);
  }


  // Lock body scroll + Escape ปิดเมนูและโมดอล
  useEffect(() => {
    const anyModal = isMenuOpen || isContactOpen || isPrivacyOpen || isCookieOpen;
    if (!anyModal) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (isContactOpen) setIsContactOpen(false);
      else if (isPrivacyOpen) setIsPrivacyOpen(false);
      else if (isCookieOpen) setIsCookieOpen(false);
      else if (isMenuOpen) setIsMenuOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [isMenuOpen, isContactOpen, isPrivacyOpen, isCookieOpen]);

  // เมนูหลัก 5 รายการกระชับ ไม่มีวันชนกันที่ความละเอียดจอโน้ตบุ๊กโรงเรียน (1280px–1366px)
  const navLinks: { name: string; path: string; icon: React.ReactNode; badge?: number; badgeOverdue?: boolean }[] = [
    { name: 'หน้าแรก', path: '/', icon: <Home size={17} /> },
    { name: 'บทเรียน', path: '/courses', icon: <BookOpen size={17} /> },
  ];

  if (scoreEligible) {
    navLinks.push({
      name: 'ใบงาน',
      path: '/homework',
      icon: <ClipboardCheck size={17} />,
      badge: homeworkAlertInfo.missingTotal,
      badgeOverdue: homeworkAlertInfo.overdueCount > 0,
    });
    navLinks.push({ name: 'เกมฝึก', path: '/games', icon: <Gamepad2 size={17} /> });
    navLinks.push({ name: 'คะแนนของฉัน', path: '/dashboard', icon: <LayoutDashboard size={17} /> });
  } else {
    navLinks.push({ name: 'เกมฝึก', path: '/games', icon: <Gamepad2 size={17} /> });
    navLinks.push({ name: 'แหล่งเรียนรู้', path: '/resources', icon: <Library size={17} /> });
    if (adminUser) {
      navLinks.push({ name: 'พื้นที่ครู', path: '/admin', icon: <LayoutDashboard size={17} /> });
    } else {
      navLinks.push({ name: 'ห้องเรียน 3D', path: '/world', icon: <Box size={17} /> });
    }
  }

  // เมนูเสริมในลิ้นชักมือถือ (เข้าถึงทุกพื้นที่ได้ครบ)
  const mobileExtraLinks: { name: string; path: string; icon: React.ReactNode }[] = [
    { name: 'แหล่งเรียนรู้เสริม', path: '/resources', icon: <Library size={17} /> },
    { name: 'ห้องเรียน 3D', path: '/world', icon: <Box size={17} /> },
    { name: 'เข้าร่วม Live Quiz', path: '/live', icon: <Radio size={17} /> },
  ];

  return (
    <div className="app-container">
      <a className="portal-skip-link" href="#portal-main">ข้ามไปเนื้อหา</a>
      {!isImmersive && <nav className={`navbar ${scrolled ? 'scrolled' : ''}`}>
        <div className="container nav-content">
          {/* Logo */}
          <Link to="/" className="logo">
            <span className="logo-icon">KJ</span>
            <span className="logo-text">Kru James<span>.com</span></span>
          </Link>

          {/* Desktop nav links */}
          <div className="nav-links-desktop">
            {navLinks.map((link) => (
              <Link
                key={link.path}
                to={link.path}
                className={`nav-item ${isPortalNavActive(location.pathname, link.path) ? 'active' : ''}`}
                aria-current={isPortalNavActive(location.pathname, link.path) ? 'page' : undefined}
                title={link.name}
                aria-label={link.name}
              >
                {link.icon}
                <span className="nav-label">{link.name}</span>
                {typeof link.badge === 'number' && link.badge > 0 && (
                  <span
                    className="nav-badge"
                    title={link.badgeOverdue ? `มีงานค้างส่ง/เลยกำหนด ${link.badge} ชิ้น` : `มีงานรอส่ง ${link.badge} ชิ้น`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      minWidth: 18,
                      height: 18,
                      padding: '0 5px',
                      borderRadius: 999,
                      fontSize: '0.68rem',
                      fontWeight: 800,
                      color: '#fff',
                      background: link.badgeOverdue ? '#ef4444' : '#f59e0b',
                      boxShadow: link.badgeOverdue ? '0 0 8px rgba(239,68,68,0.45)' : 'none',
                    }}
                  >
                    {link.badge}
                  </span>
                )}
              </Link>
            ))}
          </div>

          {/* Right actions */}
          <div className="nav-actions">
            <SearchBar />
            <DarkModeToggle />
            {scoreEligible && (
              <Suspense fallback={null}>
                <AchievementsBadge />
              </Suspense>
            )}
            <button 
              type="button"
              className="icon-btn" 
              onClick={() => setIsContactOpen(true)} 
              title="ติดต่อสอบถาม"
              aria-label="ติดต่อสอบถามครูเจมส์"
            >
              <Mail size={18} />
            </button>

            {user ? (
              <div className="user-chip">
                <div className="user-chip-avatar">{user.name.charAt(0)}</div>
                <div className="user-chip-info">
                  <span className="user-chip-name">
                    {user.name.split(' ')[0]}
                    {partner && <span className="partner-tag">👯</span>}
                  </span>
                  <span className="user-chip-class">
                    {externalVisitor ? 'ผู้ทดลอง • ไม่เก็บคะแนน' : adminUser ? 'ครู/ผู้ดูแล' : `${user.classroom}/${user.studentNumber}`}
                  </span>
                </div>
                {user.id !== 'admin_teacher_account' && (
                  <Link className="user-chip-switch" to="/login" title="เปลี่ยนนักเรียน">
                    เปลี่ยน
                  </Link>
                )}
                <button type="button" className="user-chip-logout" onClick={logout} title="ออกจากระบบ" aria-label="ออกจากระบบ">
                  <LogOut size={14} />
                </button>
              </div>
            ) : (
              <Link to="/login" className="btn-login-nav">
                <GraduationCap size={16} /> เข้าสู่ระบบ
              </Link>
            )}

            {/* Mobile menu toggle */}
            <button className="menu-toggle" onClick={() => setIsMenuOpen(!isMenuOpen)} aria-label="เมนูหลัก" aria-expanded={isMenuOpen} aria-controls={isMenuOpen ? 'portal-mobile-menu' : undefined}>
              {isMenuOpen ? <X size={24} /> : <Menu size={24} />}
            </button>
          </div>
        </div>
      </nav>}

      {/* Mobile menu drawer */}
      {!isImmersive && isMenuOpen && (
        <>
          <div className="mobile-menu-backdrop" onClick={() => setIsMenuOpen(false)} />
          <aside className="mobile-menu" id="portal-mobile-menu" aria-label="เมนูหลัก">
            <div className="mobile-menu-header">
              <Link to="/" className="logo" onClick={() => setIsMenuOpen(false)}>
                <span className="logo-icon">KJ</span>
                <span className="logo-text">Kru James<span>.com</span></span>
              </Link>
              <button onClick={() => setIsMenuOpen(false)} className="icon-btn" aria-label="ปิดเมนู">
                <X size={20} />
              </button>
            </div>

            {user && (
              <div className="mobile-user-card">
                <div className="user-chip-avatar large">{user.name.charAt(0)}</div>
                <div>
                  <div className="user-chip-name large">
                    {user.name}
                    {partner && <span className="partner-tag">👯 {partner.name.split(' ').slice(-1)[0]}</span>}
                  </div>
                  <div className="user-chip-class">
                    {externalVisitor ? 'ผู้ทดลองภายนอก • ไม่เก็บคะแนน' : adminUser ? 'ครู/ผู้ดูแลระบบ' : `ชั้น ${user.classroom} • เลขที่ ${user.studentNumber}`}
                  </div>
                </div>
              </div>
            )}

            <nav className="mobile-nav-links">
              {navLinks.map((link) => (
                <Link
                  key={link.path}
                  to={link.path}
                  className={`mobile-nav-item ${isPortalNavActive(location.pathname, link.path) ? 'active' : ''}`}
                  aria-current={isPortalNavActive(location.pathname, link.path) ? 'page' : undefined}
                >
                  {link.icon}
                  <span>{link.name}</span>
                  {typeof link.badge === 'number' && link.badge > 0 && (
                    <span
                      style={{
                        marginLeft: 'auto',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        minWidth: 22,
                        height: 20,
                        padding: '0 6px',
                        borderRadius: 999,
                        fontSize: '0.72rem',
                        fontWeight: 800,
                        color: '#fff',
                        background: link.badgeOverdue ? '#ef4444' : '#f59e0b',
                      }}
                    >
                      {link.badge} ชิ้น
                    </span>
                  )}
                </Link>
              ))}
              <div className="mobile-nav-divider">
                พื้นที่เพิ่มเติม
              </div>
              {mobileExtraLinks
                .filter((extra) => !navLinks.some((n) => n.path === extra.path))
                .map((extra) => (
                  <Link
                    key={extra.path}
                    to={extra.path}
                    className={`mobile-nav-item ${isPortalNavActive(location.pathname, extra.path) ? 'active' : ''}`}
                    onClick={() => setIsMenuOpen(false)}
                  >
                    {extra.icon}
                    <span>{extra.name}</span>
                  </Link>
                ))}
            </nav>

            <div className="mobile-menu-footer">
              {user ? (
                <>
                  {user.id !== 'admin_teacher_account' && (
                    <Link className="btn-login-full" to="/login" onClick={() => setIsMenuOpen(false)}>
                      <GraduationCap size={16} /> เปลี่ยนนักเรียน
                    </Link>
                  )}
                  <button className="btn-logout-full" onClick={() => { logout(); setIsMenuOpen(false); }}>
                    <LogOut size={16} /> ออกจากระบบ
                  </button>
                </>
              ) : (
                <Link to="/login" className="btn-login-full">
                  <GraduationCap size={16} /> เข้าสู่ระบบ
                </Link>
              )}
            </div>
          </aside>
        </>
      )}

      <main id="portal-main" tabIndex={-1}>{children}</main>

      {/* Floating AI Tutor & แชทรวมกับครู / ส่งลิงก์ให้ทุกคน (ซ่อนในหน้าสไลด์บทเรียนเพื่อไม่ให้ทับปุ่มเปลี่ยนสไลด์) */}
      {user && !hideFloatingWidgets && (
        <Suspense fallback={null}>
          <ClassroomChatWidget />
          <AITutor />
        </Suspense>
      )}

      {!isImmersive && <div className="footer-top-gradient"></div>}
      {!isImmersive && <footer className="footer">
        <div className="container footer-content">
          <div className="footer-brand-section">
            <div className="footer-logo">
              <span className="logo-icon">KJ</span>
              <strong>Kru James Portal</strong>
            </div>
            <p className="footer-desc">
              ระบบสารสนเทศเพื่อสนับสนุนการจัดการเรียนรู้รายวิชาเทคโนโลยีและวิทยาการคำนวณ โรงเรียนบ้านคลองมดแดง
            </p>
            <div className="footer-school-tag">
              🏫 โรงเรียนบ้านคลองมดแดง (สพป.กำแพงเพชร เขต 2)
            </div>
            <div style={{ marginTop: '0.85rem' }}>
              <Link
                to="/portfolio"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  padding: '0.45rem 0.95rem',
                  borderRadius: '10px',
                  background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.15) 0%, rgba(217, 119, 6, 0.25) 100%)',
                  color: '#fbbf24',
                  fontWeight: 700,
                  fontSize: '0.86rem',
                  textDecoration: 'none',
                  border: '1px solid rgba(245, 158, 11, 0.4)',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
                }}
              >
                💼 แฟ้มสะสมงาน ว.PA ครูเจมส์ (Portfolio) ↗
              </Link>
            </div>
          </div>
          
          <div className="footer-policy-card">
            <div className="policy-card-icon">🛡️</div>
            <div className="policy-card-info">
              <h4>การคุ้มครองข้อมูลส่วนบุคคล (PDPA)</h4>
              <p>ระบบบันทึกเวลาเรียน คะแนนสะสม และแบบทดสอบของนักเรียน ได้รับการดูแลตาม พ.ร.บ. คุ้มครองข้อมูลส่วนบุคคล เพื่อการประเมินผลสัมฤทธิ์ทางการเรียนเฉพาะบุคคล โดยไม่มีการเผยแพร่ภายนอก</p>
              <div className="policy-card-links">
                <a href="#" onClick={(e) => { e.preventDefault(); setIsPrivacyOpen(true); }}>ความเป็นส่วนตัว ↗</a>
                <a href="#" onClick={(e) => { e.preventDefault(); setIsCookieOpen(true); }}>การใช้งานคุกกี้ 🍪</a>
              </div>
            </div>
          </div>
          
          <div className="footer-policy-card">
            <div className="policy-card-icon">⚖️</div>
            <div className="policy-card-info">
              <h4>ความโปร่งใสทางลิขสิทธิ์ (Copyright)</h4>
              <p>เนื้อหาบทเรียน สไลด์สื่อการสอน และวิดีโอประกอบการเรียนรู้ในเว็บไซต์นี้ ได้รับการเผยแพร่ภายใต้หลักการใช้งานที่ชอบธรรม (Fair Use) เพื่อประโยชน์การศึกษาภายในโรงเรียนเท่านั้น</p>
              <div className="policy-card-links">
                <span className="non-commercial-badge">🤝 กิจกรรมเพื่อการศึกษา (Non-Commercial)</span>
              </div>
            </div>
          </div>
        </div>
        
        <div className="footer-bottom">
          <div className="container footer-bottom-inner">
            <p className="footer-copyright">
              © 2026 ห้องเรียนครูเจมส์. สงวนลิขสิทธิ์ทั้งหมด. จัดทำเพื่อประโยชน์ทางการเรียนการสอน
            </p>
            <div className="footer-policy-links">
              <a href="#" onClick={(e) => { e.preventDefault(); setIsPrivacyOpen(true); }}>
                นโยบายความเป็นส่วนตัว (Privacy Policy)
              </a>
              <span className="divider"></span>
              <a href="#" onClick={(e) => { e.preventDefault(); setIsCookieOpen(true); }}>
                นโยบายคุกกี้ (Cookie Policy)
              </a>
            </div>
          </div>
        </div>
      </footer>}

      {isContactOpen && (
        <div className="contact-overlay" onClick={() => setIsContactOpen(false)}>
          <div className="contact-modal" role="dialog" aria-modal="true" aria-label="ช่องทางการติดต่อสอบถาม" onClick={(e) => e.stopPropagation()}>
            <div className="contact-header">
              <h2>📞 ช่องทางการติดต่อสอบถาม</h2>
              <button className="contact-close-btn" onClick={() => setIsContactOpen(false)} aria-label="ปิด">
                <X size={20} />
              </button>
            </div>
            <div className="contact-body">
              <div className="contact-profile">
                <div className="contact-avatar">KJ</div>
                <div>
                  <h3>คุณครูเจมส์ (Kru James)</h3>
                  <p className="contact-role">ครูผู้สอนวิชาคอมพิวเตอร์และเทคโนโลยี</p>
                  <p className="contact-school">โรงเรียนบ้านคลองมดแดง</p>
                </div>
              </div>
              
              <div className="contact-info-list">
                <div className="contact-info-item">
                  <div className="contact-info-icon"><Mail size={18} /></div>
                  <div className="contact-info-text">
                    <span className="contact-label">อีเมลติดต่อ</span>
                    <a href="mailto:oouu7788james77@gmail.com">oouu7788james77@gmail.com</a>
                  </div>
                </div>

                <div className="contact-info-item">
                  <div className="contact-info-icon"><Phone size={18} /></div>
                  <div className="contact-info-text">
                    <span className="contact-label">เบอร์โทรศัพท์ติดต่อ</span>
                    <a href="tel:0638233966">063-823-3966</a>
                  </div>
                </div>

                <div className="contact-info-item">
                  <div className="contact-info-icon"><Globe size={18} /></div>
                  <div className="contact-info-text">
                    <span className="contact-label">หน้าเพจ/โซเชียลมีเดีย</span>
                    <a href="https://www.facebook.com/search/top?q=%E0%B8%AD%E0%B8%99%E0%B8%B1%E0%B8%99%E0%B8%95%E0%B8%8A%E0%B8%B1%E0%B8%A2%20%E0%B9%80%E0%B8%9E%E0%B9%87%E0%B8%8A%E0%B8%A3%E0%B8%A3%E0%B8%B5%E0%B9%88" target="_blank" rel="noopener noreferrer">อนันตชัย เพ็ชรรี่ (Facebook)</a>
                  </div>
                </div>

                <div className="contact-info-item">
                  <div className="contact-info-icon"><MapPin size={18} /></div>
                  <div className="contact-info-text">
                    <span className="contact-label">ที่ตั้งโรงเรียน</span>
                    <span>โรงเรียนบ้านคลองมดแดง ต.คลองมดแดง อ.เมือง จ.กำแพงเพชร</span>
                  </div>
                </div>
              </div>

              <div className="contact-notice">
                💡 <strong>หมายเหตุ:</strong> นักเรียนที่ติดปัญหาระบบเช็คชื่อ คะแนน หรือการล็อกอินเข้าเรียน สามารถติดต่อผ่านเบอร์โทร อีเมล หรือ Facebook ด้านบน หรือแจ้งในชั่วโมงเรียนคอมพิวเตอร์ได้โดยตรงครับ
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Privacy Policy Modal */}
      {isPrivacyOpen && (
        <div className="contact-overlay" onClick={() => setIsPrivacyOpen(false)}>
          <div className="contact-modal policy-modal" role="dialog" aria-modal="true" aria-label="นโยบายความเป็นส่วนตัว" onClick={(e) => e.stopPropagation()}>
            <div className="contact-header">
              <h2 className="policy-title">🛡️ นโยบายความเป็นส่วนตัว (Privacy Policy)</h2>
              <button className="contact-close-btn" onClick={() => setIsPrivacyOpen(false)} aria-label="ปิด">
                <X size={20} />
              </button>
            </div>
            <div className="contact-body policy-body">
              <div className="policy-section">
                <h3>1. วัตถุประสงค์</h3>
                <p>เว็บไซต์ห้องเรียนครูเจมส์ (krujames.com) จัดทำขึ้นเพื่อใช้ในการเรียนการสอนวิชาคอมพิวเตอร์และเทคโนโลยี โรงเรียนบ้านคลองมดแดง เพื่อช่วยบันทึกการเช็คชื่อ ส่งการบ้าน และวัดประเมินผลการเรียนรู้ของนักเรียน</p>
              </div>
              <div className="policy-section">
                <h3>2. การจัดเก็บข้อมูล</h3>
                <p>ระบบจะจัดเก็บข้อมูลพื้นฐานเฉพาะที่จำเป็น ได้แก่ ชื่อ-นามสกุล ชั้นเรียน เลขที่ บันทึกการเข้าเรียน คะแนนสอบ และคะแนนทักษะ K/P/A เพื่อประมวลผลเป็นสมุดรายงานผลการเรียนส่วนบุคคล</p>
              </div>
              <div className="policy-section">
                <h3>3. ความปลอดภัยและการเผยแพร่</h3>
                <p>ข้อมูลการเรียนทั้งหมดจะถูกจัดเก็บเป็นความลับและเข้าถึงได้โดยคุณครูผู้สอนเพื่อวัตถุประสงค์ในการประเมินผลการเรียนรู้ของนักเรียนเท่านั้น จะไม่มีการเปิดเผยข้อมูลส่วนบุคคลหรือคะแนนของนักเรียนแก่บุคคลภายนอกหรือนำไปใช้ในเชิงพาณิชย์โดยเด็ดขาด</p>
              </div>
              <div className="policy-section">
                <h3>4. สิทธิ์ของนักเรียนและผู้ปกครอง</h3>
                <p>นักเรียนและผู้ปกครองมีสิทธิ์ในการขอดูลบ หรือแก้ไขข้อมูลส่วนบุคคลให้ถูกต้องได้ทุกเมื่อ โดยสามารถแจ้งความประสงค์ผ่านคุณครูผู้สอนประจำวิชาได้โดยตรง</p>
              </div>
              <button className="btn-policy-close" onClick={() => setIsPrivacyOpen(false)}>
                รับทราบและยอมรับนโยบาย
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cookie Policy Modal */}
      {isCookieOpen && (
        <div className="contact-overlay" onClick={() => setIsCookieOpen(false)}>
          <div className="contact-modal policy-modal" role="dialog" aria-modal="true" aria-label="นโยบายคุกกี้" onClick={(e) => e.stopPropagation()}>
            <div className="contact-header">
              <h2 className="policy-title">🍪 นโยบายคุกกี้ (Cookie Policy)</h2>
              <button className="contact-close-btn" onClick={() => setIsCookieOpen(false)} aria-label="ปิด">
                <X size={20} />
              </button>
            </div>
            <div className="contact-body policy-body">
              <div className="policy-section">
                <h3>1. คุกกี้ (Cookies) คืออะไร?</h3>
                <p>คุกกี้คือข้อมูลขนาดเล็กที่ถูกบันทึกไว้ในเบราว์เซอร์ของอุปกรณ์ท่านเมื่อเข้าใช้งานเว็บไซต์ เพื่อช่วยจดจำข้อมูลการตั้งค่าและประวัติการทำงานของคุณ</p>
              </div>
              <div className="policy-section">
                <h3>2. คุกกี้ที่ใช้บนเว็บไซต์นี้</h3>
                <p>เราใช้คุกกี้ประเภท <strong>"คุกกี้ที่มีความจำเป็นอย่างยิ่ง" (Essential Cookies)</strong> ซึ่งมีความสำคัญต่อการทำงานของระบบในการจดจำบัญชีเข้าใช้งานของนักเรียนเพื่อหลีกเลี่ยงการต้องเข้าสู่ระบบซ้ำทุกครั้ง และบันทึกคะแนนกิจกรรมการเรียนรู้แบบออฟไลน์/ออนไลน์</p>
              </div>
              <div className="policy-section">
                <h3>3. การจัดการคุกกี้</h3>
                <p>นักเรียนสามารถเลือกปิดหรือล้างคุกกี้ผ่านเมนูตั้งค่าความเป็นส่วนตัวในเบราว์เซอร์ของท่านได้ตลอดเวลา อย่างไรก็ดี หากท่านเลือกปฏิเสธการใช้งานคุกกี้ ฟังก์ชันการจำข้อมูลล็อกอินและคะแนนสะสมชั่วคราวบางส่วนอาจทำงานได้ไม่สมบูรณ์</p>
              </div>
              <button className="btn-policy-close" onClick={() => setIsCookieOpen(false)}>
                รับทราบและยอมรับนโยบาย
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Layout;
