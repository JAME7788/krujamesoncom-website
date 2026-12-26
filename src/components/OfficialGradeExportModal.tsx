import React, { useEffect, useState, useMemo } from 'react';
import {
  FileSpreadsheet, Download, Printer, Users,
  BarChart3, FileText, X, Layers, Award, RefreshCw
} from 'lucide-react';
import {
  getClassroomExportSummary,
  downloadClassroomExcelFile,
  downloadClassroomCsvFile,
  downloadMasterCsvFile,
  downloadSchoolMisCsvFile,
  type ClassroomExportSummary,
} from '../services/gradeExportService';
import {
  downloadClassroomPp5Docx,
  downloadClassroomPp5CompleteExcel,
  downloadClassroomPp6Excel,
  downloadClassroomPp6Docx,
} from '../services/pp5CompleteGeneratorService';
import { syncAllRostersWithOfficialDmc2569 } from '../services/rosterService';
import { allClassrooms2569 } from '../data/students2569';
import {
  getSubjectsForClassroom,
  getGradingPolicy,
  fetchClassroomFromFirebase,
  loadGrades,
  mergeRemoteWithLocalGrades,
  cacheGradesLocally,
  type Subject,
} from '../services/gradeService';
import { OfficialPp5PrintLayout } from './OfficialPp5PrintLayout';
import { StudentGradeSlipPrintLayout } from './StudentGradeSlipPrintLayout';
import { useToast } from './Toast';

interface OfficialGradeExportModalProps {
  initialClassroom?: string;
  initialSubject?: Subject;
  isOpen: boolean;
  onClose: () => void;
}

export const OfficialGradeExportModal: React.FC<OfficialGradeExportModalProps> = ({
  initialClassroom = 'ป.1',
  initialSubject = 'main',
  isOpen,
  onClose,
}) => {
  const [selectedClassroom, setSelectedClassroom] = useState<string>(initialClassroom);
  const [selectedSubject, setSelectedSubject] = useState<Subject>(initialSubject);
  const [printMode, setPrintMode] = useState<'none' | 'pp5' | 'slips'>('none');
  const [selectedStudentForSlip, setSelectedStudentForSlip] = useState<string | undefined>(undefined);
  const [rosterVersion, setRosterVersion] = useState<number>(0);
  const [syncingCloud, setSyncingCloud] = useState<boolean>(false);
  const toast = useToast();
  const weights = getGradingPolicy(selectedClassroom);

  const subjects = useMemo(() => getSubjectsForClassroom(selectedClassroom), [selectedClassroom]);

  // Sync props when modal opens so it reflects the active classroom/subject in GradeBook
  const openSyncKey = `${isOpen}_${initialClassroom}_${initialSubject}`;
  const [prevOpenSyncKey, setPrevOpenSyncKey] = useState(openSyncKey);
  if (openSyncKey !== prevOpenSyncKey) {
    setPrevOpenSyncKey(openSyncKey);
    if (isOpen) {
      setSelectedClassroom(initialClassroom);
      setSelectedSubject(initialSubject);
      setPrintMode('none');
      setSelectedStudentForSlip(undefined);
    }
  }

  // Adjust subject when classroom changes
  const activeSubject: Subject = useMemo(() => {
    if (selectedClassroom.startsWith('ป.')) return 'main';
    if (!subjects.some((s) => s.id === selectedSubject)) return subjects[0]?.id || 'cs';
    return selectedSubject;
  }, [selectedClassroom, selectedSubject, subjects]);

  // Fetch latest classroom grades from Cloud before exporting so another device never exports stale zeros
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setSyncingCloud(true);
      void fetchClassroomFromFirebase(selectedClassroom, activeSubject)
        .then((remote) => {
          if (cancelled) return;
          if (remote && remote.length > 0) {
            const merged = mergeRemoteWithLocalGrades(remote, loadGrades(selectedClassroom, activeSubject));
            cacheGradesLocally(selectedClassroom, merged, activeSubject);
            setRosterVersion((v) => v + 1);
          }
        })
        .catch(() => undefined)
        .finally(() => {
          if (!cancelled) setSyncingCloud(false);
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isOpen, selectedClassroom, activeSubject]);

  const summary: ClassroomExportSummary = useMemo(() => {
    void rosterVersion;
    return getClassroomExportSummary(selectedClassroom, activeSubject);
  }, [selectedClassroom, activeSubject, rosterVersion]);

  if (!isOpen) return null;

  // Render Fullscreen Print Layouts
  if (printMode === 'pp5') {
    return (
      <OfficialPp5PrintLayout
        summary={summary}
        onClose={() => setPrintMode('none')}
      />
    );
  }

  if (printMode === 'slips') {
    return (
      <StudentGradeSlipPrintLayout
        summary={summary}
        selectedStudentCode={selectedStudentForSlip}
        onClose={() => {
          setPrintMode('none');
          setSelectedStudentForSlip(undefined);
        }}
      />
    );
  }

  const handleSyncDmcRoster = async () => {
    const result = await syncAllRostersWithOfficialDmc2569();
    setRosterVersion((v) => v + 1);
    toast.show(
      `ซิงค์รายชื่อตามไฟล์ยืนยัน DMC (10 มิ.ย. 69) สำเร็จ: อัปเดต ${result.syncedCount} ห้อง (${result.totalStudents} คน)`,
      'success'
    );
  };

  const handleDownloadCompleteDocx = () => {
    downloadClassroomPp5Docx(summary);
    toast.show(`ดาวน์โหลดเล่มรายงาน Word ปพ.5 (${selectedClassroom}) สำเร็จ`, 'success');
  };

  const handleDownloadCompleteExcel = () => {
    downloadClassroomPp5CompleteExcel(summary);
    toast.show(`ดาวน์โหลดเล่ม Excel ปพ.5 สมบูรณ์ 9 ชีต (${selectedClassroom}) สำเร็จ`, 'success');
  };

  const handleDownloadPp6Excel = () => {
    downloadClassroomPp6Excel(summary);
    toast.show(`ดาวน์โหลด Excel ปพ.6 4 ชีต (${selectedClassroom}) สำเร็จ`, 'success');
  };

  const handleDownloadPp6Docx = () => {
    downloadClassroomPp6Docx(summary);
    toast.show(`ดาวน์โหลด Word ปพ.6 (${selectedClassroom}) สำเร็จ`, 'success');
  };

  const handleDownloadExcel = () => {
    downloadClassroomExcelFile(selectedClassroom, activeSubject);
    toast.show(`ดาวน์โหลด Excel ปพ.5 (${selectedClassroom}) สำเร็จ`, 'success');
  };

  const handleDownloadCsv = () => {
    downloadClassroomCsvFile(selectedClassroom, activeSubject);
    toast.show(`ดาวน์โหลด CSV (${selectedClassroom}) สำเร็จ`, 'success');
  };

  const handleDownloadMaster = () => {
    downloadMasterCsvFile();
    toast.show('ดาวน์โหลด Master CSV รวมทุกห้อง (109 คน) สำเร็จ', 'success');
  };

  const handleDownloadSchoolMis = () => {
    try {
      downloadSchoolMisCsvFile(selectedClassroom, activeSubject);
      toast.show(`ดาวน์โหลดไฟล์ SchoolMIS (${selectedClassroom}) สำเร็จ`, 'success');
    } catch (error) {
      toast.show(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  return (
    <div className="export-modal-overlay" onClick={onClose}>
      <div className="export-modal-card" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="export-modal-header">
          <div className="export-title-group">
            <div className="export-icon-badge">
              <FileSpreadsheet size={24} />
            </div>
            <div>
              <h2>ศูนย์ส่งออกเอกสาร ปพ.5 - ปพ.6 และผลการเรียน</h2>
              <p>โรงเรียนบ้านคลองมดแดง • ส่งฝ่ายวิชาการ / ลงระบบทะเบียน / พิมพ์แจกผู้ปกครอง (DMC 10 มิ.ย. 2569)</p>
            </div>
          </div>
          <button type="button" className="btn-close-modal" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        {/* Filter Controls */}
        <div className="export-controls-bar">
          <div className="control-group">
            <label>เลือกระดับชั้น:</label>
            <div className="classroom-chip-group">
              {allClassrooms2569.map((cls) => (
                <button
                  key={cls}
                  type="button"
                  className={`chip-btn ${selectedClassroom === cls ? 'active' : ''}`}
                  onClick={() => setSelectedClassroom(cls)}
                >
                  {cls}
                </button>
              ))}
            </div>
          </div>

          {subjects.length > 1 && (
            <div className="control-group">
              <label>เลือกรายวิชา:</label>
              <div className="subject-chip-group">
                {subjects.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className={`chip-btn ${activeSubject === s.id ? 'active' : ''}`}
                    onClick={() => setSelectedSubject(s.id)}
                  >
                    {s.emoji} {s.title} ({s.code})
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="control-group" style={{ marginLeft: 'auto' }}>
            <button
              type="button"
              className="chip-btn"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                background: '#ecfdf5',
                color: '#065f46',
                borderColor: '#a7f3d0',
                fontWeight: 600,
              }}
              onClick={handleSyncDmcRoster}
              title="รีเซ็ตและซิงค์รายชื่อนักเรียนทุกห้องให้ตรงกับไฟล์ยืนยัน DMC 10 มิ.ย. 2569 ล่าสุด"
            >
              <RefreshCw size={14} /> ซิงค์รายชื่อยืนยัน DMC (10 มิ.ย. 69)
            </button>
          </div>
        </div>

        {/* Hero Banner: เล่ม ปพ.5 ฉบับสมบูรณ์ (Excel & Word) */}
        <div className="official-complete-banner">
          <div className="banner-left">
            <div className="banner-badge"><Award size={15} /> มาตรฐาน สพฐ. 2569</div>
            <h3>เล่มรายงาน ปพ.5 ฉบับสมบูรณ์ (Excel 9 ชีต &amp; Word)</h3>
            <p>
              ดึงข้อมูลสดจาก Gradebook + เช็คชื่อ 20 สัปดาห์ ครบ 9 หมวดตามแบบ สพฐ.: หน้าปก, ข้อมูลเกี่ยวกับนักเรียน (เลข ปชช. 13 หลัก, วันเกิด, บิดา/มารดา), เวลาเรียน, สรุปเวลา, สรุปคะแนน K/P/A, คุณลักษณะ, อ่านคิด, ตัวชี้วัด และปกหลัง
            </p>
          </div>
          <div className="banner-actions">
            <button type="button" className="btn-banner-action btn-banner-word" onClick={handleDownloadCompleteDocx}>
              <FileText size={18} /> ดาวน์โหลดเล่ม Word (.doc มาตรฐานราชการ)
            </button>
            <button type="button" className="btn-banner-action btn-banner-excel" onClick={handleDownloadCompleteExcel}>
              <FileSpreadsheet size={18} /> ดาวน์โหลดเล่ม Excel (9 ชีต สพฐ.)
            </button>
          </div>
        </div>

        {/* Main Action Grid */}
        <div className="export-action-grid">
          {/* Card 1: Excel Format */}
          <div className="action-card primary-card">
            <div className="action-card-top">
              <div className="action-icon excel-icon"><FileSpreadsheet size={22} /></div>
              <span className="card-badge">ตารางคะแนน</span>
            </div>
            <h3>สเปรดชีตสรุปคะแนน</h3>
            <p>ไฟล์ .xls จัดหัวตาราง สีสัน ขอบเส้น และสถิติวัดผล เปิดใน Microsoft Excel หรือ Google Sheets ได้ทันที</p>
            <div className="action-btn-group">
              <button type="button" className="btn-action btn-excel" onClick={handleDownloadExcel}>
                <Download size={16} /> โหลด Excel (.xls)
              </button>
              <button type="button" className="btn-action btn-outline" onClick={handleDownloadCsv}>
                โหลด CSV
              </button>
            </div>
          </div>

          {/* Card 2: Official Print A4 */}
          <div className="action-card print-card">
            <div className="action-card-top">
              <div className="action-icon print-icon"><Printer size={22} /></div>
              <span className="card-badge">เอกสารทางการ</span>
            </div>
            <h3>พิมพ์แบบ ปพ.5 ทางการ</h3>
            <p>แบบฟอร์มกระดาษ A4 แนวนอน พร้อมตารางคะแนนรวม, สรุปผลสัมฤทธิ์ และช่องลงนาม 3 ฝ่ายพร้อมส่งวิชาการ</p>
            <button type="button" className="btn-action btn-print" onClick={() => setPrintMode('pp5')}>
              <Printer size={16} /> เปิดหน้าพิมพ์ ปพ.5
            </button>
          </div>

          {/* Card 3: Grade Slips & PP6 */}
          <div className="action-card slip-card-action">
            <div className="action-card-top">
              <div className="action-icon slip-icon"><FileText size={22} /></div>
              <span className="card-badge">ปพ.6 ทางการ</span>
            </div>
            <h3>รายงานผล ปพ.6 รายบุคคล</h3>
            <p>แบบฟอร์ม ปพ.6 สพฐ. ครบ 4 หมวด หรือใบเกรดย่อ 2 คน/แผ่น พร้อมออก Excel (4 ชีต) และ Word (.doc)</p>
            <div className="action-btn-group" style={{ marginBottom: '6px' }}>
              <button
                type="button"
                className="btn-action btn-excel"
                onClick={handleDownloadPp6Excel}
                title="ดาวน์โหลด Excel ปพ.6 (4 ชีต: กำหนดข้อมูล, บันทึกคะแนน, คุณลักษณะ, รายงาน ปพ.6)"
              >
                <FileSpreadsheet size={15} /> โหลด Excel ปพ.6
              </button>
              <button
                type="button"
                className="btn-action btn-outline"
                onClick={handleDownloadPp6Docx}
                title="ดาวน์โหลด Word ปพ.6 ทั้งห้อง"
              >
                <FileText size={15} /> โหลด Word
              </button>
            </div>
            <button type="button" className="btn-action btn-slip" onClick={() => setPrintMode('slips')}>
              <Users size={16} /> เปิดหน้าพิมพ์ ปพ.6 ({summary.stats.totalStudents} คน)
            </button>
          </div>

          {/* Card 4: Master All Classes */}
          <div className="action-card master-card">
            <div className="action-card-top">
              <div className="action-icon master-icon"><Layers size={22} /></div>
              <span className="card-badge">รวม 9 ห้อง</span>
            </div>
            <h3>Master รวมทุกห้อง ป.1-ม.3</h3>
            <p>รวมข้อมูลคะแนนนักเรียนทั้ง 109 คนในไฟล์เดียว สำหรับส่งต่อให้ฝ่ายวิชาการนำไปรวมระบบกลาง</p>
            <div className="action-btn-group">
              <button type="button" className="btn-action btn-master" onClick={handleDownloadMaster}>
                <Download size={16} /> โหลด Master รวมทุกห้อง
              </button>
              <button type="button" className="btn-action btn-outline" onClick={handleDownloadSchoolMis}>
                โหลด SchoolMIS
              </button>
            </div>
          </div>
        </div>

        {/* Live Preview Section */}
        <div className="export-preview-section">
          <div className="preview-header">
            <div className="preview-title">
              <BarChart3 size={18} />
              <h4>
                ตัวอย่างข้อมูล: ชั้น {selectedClassroom} • {summary.subjectTitle} ({summary.stats.totalStudents} คน)
                {syncingCloud && <small style={{ marginLeft: 8, color: '#2563eb' }}>กำลังซิงค์ข้อมูลล่าสุดจากคลาวด์...</small>}
              </h4>
            </div>
            <div className="quick-stats-pills">
              <span className="pill">เฉลี่ย: <strong>{summary.stats.meanScore}</strong></span>
              <span className="pill">S.D.: <strong>{summary.stats.sdScore}</strong></span>
              <span className="pill pill-success">เวลาเรียน: <strong>{summary.attendanceSummary.averagePercentage}%</strong></span>
              <span className="pill pill-success">เกรด 3 ขึ้นไป: <strong>{summary.stats.qualityPercentage}%</strong></span>
              <span className="pill pill-pass">ผ่านเกณฑ์: <strong>{summary.stats.passPercentage}%</strong></span>
            </div>
          </div>

          {/* Grade Distribution Bar */}
          <div className="grade-bar-wrapper">
            <div className="grade-bar-track">
              {(['4', '3.5', '3', '2.5', '2', '1.5', '1', '0'] as const).map((g) => {
                const pct = summary.stats.gradePercentages[g];
                if (pct === 0) return null;
                return (
                  <div
                    key={g}
                    className={`grade-segment grade-seg-${g.replace('.', '_')}`}
                    style={{ width: `${pct}%` }}
                    title={`เกรด ${g}: ${summary.stats.gradeCounts[g]} คน (${pct}%)`}
                  >
                    {pct > 5 && <span>เกรด {g} ({summary.stats.gradeCounts[g]})</span>}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Table Preview */}
          <div className="preview-table-container">
            <table className="modal-preview-table">
              <thead>
                <tr>
                  <th>เลขที่</th>
                  <th>รหัส</th>
                  <th>เลข ปชช. 13 หลัก</th>
                  <th>ชื่อ - นามสกุล</th>
                  <th>เวลาเรียน</th>
                  <th>คะแนนเก็บ ({weights.COLLECTED})</th>
                  <th>สอบ ({weights.EXAM})</th>
                  <th>รวม ({weights.TOTAL})</th>
                  <th>เกรด</th>
                  <th>ผลการตัดสิน</th>
                  <th>พิมพ์รายคน</th>
                </tr>
              </thead>
              <tbody>
                {summary.rows.map((r) => (
                  <tr key={r.studentCode}>
                    <td>{r.studentNo}</td>
                    <td><code>{r.studentCode}</code></td>
                    <td><small style={{ fontFamily: 'monospace', color: '#475569' }}>{r.citizenId || '-'}</small></td>
                    <td className="text-left font-sarabun">{r.fullName}</td>
                    <td>
                      <span className={`eval-tag ${r.attendanceStatus === 'ผ่าน' ? 'eval-pass' : 'eval-fail'}`} style={{ fontSize: '0.75rem' }}>
                        {r.attendancePercentage}% ({r.attendanceStatus})
                      </span>
                    </td>
                    <td>{r.totalCollected}</td>
                    <td>{r.totalExam}</td>
                    <td><strong>{r.totalScore}</strong></td>
                    <td className={`grade-highlight grade-${r.grade.replace('.', '_')}`}>
                      <strong>{r.grade}</strong>
                    </td>
                    <td>
                      <span className={`eval-tag ${r.isPassed ? 'eval-pass' : 'eval-fail'}`}>
                        {r.evaluationText}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn-print-slip-row"
                        onClick={() => {
                          setSelectedStudentForSlip(r.studentCode);
                          setPrintMode('slips');
                        }}
                      >
                        <Printer size={13} /> ใบเกรด
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <style>{`
        .export-modal-overlay {
          position: fixed;
          top: 0;
          left: 0;
          right: 0;
          bottom: 0;
          background: rgba(15, 23, 42, 0.7);
          backdrop-filter: blur(4px);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 10000;
          padding: 20px;
        }

        .export-modal-card {
          background: white;
          width: 100%;
          max-width: 1080px;
          max-height: 92vh;
          border-radius: 16px;
          box-shadow: 0 20px 40px rgba(0,0,0,0.25);
          display: flex;
          flex-direction: column;
          overflow: hidden;
          color: #1e293b;
        }

        .export-modal-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 16px 24px;
          border-bottom: 1px solid #e2e8f0;
          background: #f8fafc;
        }

        .export-title-group {
          display: flex;
          align-items: center;
          gap: 14px;
        }

        .export-icon-badge {
          width: 44px;
          height: 44px;
          border-radius: 12px;
          background: #22c55e;
          color: white;
          display: flex;
          align-items: center;
          justify-content: center;
          box-shadow: 0 4px 10px rgba(34, 197, 94, 0.3);
        }

        .export-title-group h2 {
          font-size: 1.25rem;
          font-weight: bold;
          margin: 0;
          color: #0f172a;
        }

        .export-title-group p {
          font-size: 0.85rem;
          color: #64748b;
          margin: 2px 0 0;
        }

        .btn-close-modal {
          background: transparent;
          border: none;
          color: #64748b;
          cursor: pointer;
          padding: 6px;
          border-radius: 8px;
          transition: background 0.15s;
        }
        .btn-close-modal:hover { background: #e2e8f0; color: #0f172a; }

        .export-controls-bar {
          display: flex;
          align-items: center;
          gap: 20px;
          padding: 12px 24px;
          background: #ffffff;
          border-bottom: 1px solid #f1f5f9;
          flex-wrap: wrap;
        }

        .control-group {
          display: flex;
          align-items: center;
          gap: 8px;
        }

        .control-group label {
          font-size: 0.85rem;
          font-weight: 600;
          color: #475569;
        }

        .classroom-chip-group, .subject-chip-group {
          display: flex;
          gap: 4px;
          flex-wrap: wrap;
        }

        .chip-btn {
          background: #f1f5f9;
          border: 1px solid #e2e8f0;
          padding: 5px 12px;
          border-radius: 20px;
          font-size: 0.85rem;
          font-weight: 600;
          color: #334155;
          cursor: pointer;
          transition: all 0.15s;
        }

        .chip-btn:hover { background: #e2e8f0; }
        .chip-btn.active {
          background: #92400E;
          color: white;
          border-color: #92400E;
          box-shadow: 0 2px 6px rgba(245, 158, 11, 0.25);
        }

        .official-complete-banner {
          margin: 14px 24px 0;
          padding: 16px 20px;
          background: linear-gradient(135deg, #1D1D1F 0%, #78350F 60%, #92400E 100%);
          border-radius: 14px;
          color: white;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 20px;
          box-shadow: 0 4px 14px rgba(49, 46, 129, 0.25);
        }

        .banner-left {
          flex: 1;
        }

        .banner-badge {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          background: rgba(255, 255, 255, 0.18);
          border: 1px solid rgba(255, 255, 255, 0.3);
          border-radius: 20px;
          padding: 3px 10px;
          font-size: 0.78rem;
          font-weight: 600;
          margin-bottom: 6px;
        }

        .banner-left h3 {
          font-size: 1.15rem;
          font-weight: 700;
          margin: 0 0 4px 0;
          color: #f8fafc;
        }

        .banner-left p {
          font-size: 0.82rem;
          color: #FCD34D;
          margin: 0;
          line-height: 1.4;
        }

        .banner-actions {
          display: flex;
          flex-direction: column;
          gap: 8px;
          min-width: 250px;
        }

        .btn-banner-action {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          padding: 9px 16px;
          border-radius: 10px;
          font-size: 0.88rem;
          font-weight: 700;
          cursor: pointer;
          border: none;
          transition: all 0.15s ease;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
        }

        .btn-banner-word {
          background: #ffffff;
          color: #1e3a8a;
        }
        .btn-banner-word:hover {
          background: #f1f5f9;
          transform: translateY(-1px);
        }

        .btn-banner-excel {
          background: #10b981;
          color: white;
        }
        .btn-banner-excel:hover {
          background: #059669;
          transform: translateY(-1px);
        }

        .export-action-grid {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 12px;
          padding: 16px 24px;
          background: #f8fafc;
        }

        .action-card {
          background: white;
          border: 1px solid #e2e8f0;
          border-radius: 12px;
          padding: 14px;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          box-shadow: 0 2px 6px rgba(0,0,0,0.03);
          transition: transform 0.15s, box-shadow 0.15s;
        }

        .action-card:hover {
          transform: translateY(-2px);
          box-shadow: 0 6px 16px rgba(0,0,0,0.06);
        }

        .action-card-top {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 8px;
        }

        .action-icon {
          width: 36px;
          height: 36px;
          border-radius: 8px;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .excel-icon { background: #dcfce7; color: #16a34a; }
        .print-icon { background: #FEF3C7; color: #92400E; }
        .slip-icon { background: #fef3c7; color: #d97706; }
        .master-icon { background: #FEF3C7; color: #A16207; }

        .card-badge {
          font-size: 0.72rem;
          padding: 2px 6px;
          border-radius: 6px;
          background: #f1f5f9;
          color: #475569;
          font-weight: 600;
        }

        .action-card h3 {
          font-size: 0.95rem;
          font-weight: bold;
          margin: 0 0 4px;
          color: #0f172a;
        }

        .action-card p {
          font-size: 0.78rem;
          color: #64748b;
          margin: 0 0 12px;
          line-height: 1.35;
          flex-grow: 1;
        }

        .action-btn-group {
          display: flex;
          gap: 6px;
        }

        .btn-action {
          width: 100%;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          padding: 7px 10px;
          border-radius: 8px;
          font-size: 0.82rem;
          font-weight: 600;
          border: none;
          cursor: pointer;
          transition: all 0.15s;
        }

        .btn-excel { background: #16a34a; color: white; }
        .btn-excel:hover { background: #15803d; }

        .btn-print { background: #92400E; color: white; }
        .btn-print:hover { background: #92400E; }

        .btn-slip { background: #d97706; color: white; }
        .btn-slip:hover { background: #b45309; }

        .btn-master { background: #A16207; color: white; }
        .btn-master:hover { background: #92400E; }

        .btn-outline {
          background: #f1f5f9;
          color: #334155;
          border: 1px solid #cbd5e1;
        }
        .btn-outline:hover { background: #e2e8f0; }

        .export-preview-section {
          padding: 16px 24px;
          overflow-y: auto;
          flex-grow: 1;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }

        .preview-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          flex-wrap: wrap;
          gap: 8px;
        }

        .preview-title {
          display: flex;
          align-items: center;
          gap: 8px;
          color: #0f172a;
        }

        .preview-title h4 {
          margin: 0;
          font-size: 0.95rem;
          font-weight: bold;
        }

        .quick-stats-pills {
          display: flex;
          gap: 8px;
        }

        .pill {
          font-size: 0.78rem;
          padding: 3px 8px;
          border-radius: 12px;
          background: #f1f5f9;
          color: #475569;
        }

        .pill-success { background: #dcfce7; color: #16a34a; }
        .pill-pass { background: #FEF3C7; color: #92400E; }

        .grade-bar-wrapper {
          width: 100%;
        }

        .grade-bar-track {
          display: flex;
          height: 18px;
          border-radius: 6px;
          overflow: hidden;
          background: #e2e8f0;
        }

        .grade-segment {
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 0.7rem;
          font-weight: bold;
          color: white;
        }

        .grade-seg-4 { background: #16a34a; }
        .grade-seg-3_5 { background: #22c55e; }
        .grade-seg-3 { background: #65a30d; }
        .grade-seg-2_5 { background: #ca8a04; }
        .grade-seg-2 { background: #eab308; }
        .grade-seg-1_5 { background: #f97316; }
        .grade-seg-1 { background: #f59e0b; }
        .grade-seg-0 { background: #ef4444; }

        .preview-table-container {
          border: 1px solid #e2e8f0;
          border-radius: 8px;
          overflow-y: auto;
          max-height: 240px;
        }

        .modal-preview-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 0.82rem;
          text-align: center;
        }

        .modal-preview-table th {
          position: sticky;
          top: 0;
          background: #f8fafc;
          border-bottom: 1px solid #cbd5e1;
          padding: 6px 8px;
          font-weight: bold;
          color: #475569;
        }

        .modal-preview-table td {
          border-bottom: 1px solid #f1f5f9;
          padding: 5px 8px;
        }

        .modal-preview-table tr:hover { background: #f8fafc; }

        .text-left { text-align: left; }
        .font-sarabun { font-family: 'TH Sarabun New', 'Sarabun', sans-serif; font-size: 0.95rem; }

        .grade-highlight {
          font-size: 0.95rem;
        }
        .grade-4 { color: #16a34a; }
        .grade-0 { color: #dc2626; }

        .eval-tag {
          font-size: 0.72rem;
          padding: 2px 6px;
          border-radius: 4px;
          font-weight: bold;
        }
        .eval-pass { background: #dcfce7; color: #16a34a; }
        .eval-fail { background: #fee2e2; color: #dc2626; }

        .btn-print-slip-row {
          background: #f1f5f9;
          border: 1px solid #cbd5e1;
          border-radius: 4px;
          padding: 2px 6px;
          font-size: 0.75rem;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 3px;
          color: #334155;
        }
        .btn-print-slip-row:hover {
          background: #e2e8f0;
          color: #0f172a;
        }

        @media (max-width: 900px) {
          .export-action-grid {
            grid-template-columns: repeat(2, 1fr);
          }
        }

        @media (max-width: 600px) {
          .export-action-grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </div>
  );
};
