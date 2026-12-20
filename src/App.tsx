import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Users,
  ShieldCheck,
  Sparkles,
  RotateCcw,
  Upload,
  FileUp,
  Monitor,
  Presentation,
  ClipboardCopy,
  CheckCircle2,
  QrCode,
  Lock,
  ExternalLink,
  RefreshCw,
  X,
} from 'lucide-react';

type BelbinCat = 'act' | 'think' | 'people';

interface Student {
  id: string;
  name: string;
  belbinCat?: BelbinCat;
  belbinRole?: string;
}

interface SurveyResponse {
  studentId: string;
  leaderVotes: string[]; // 1~2 (self allowed)
  wanted: string[];      // up to 4
  avoided: string[];     // up to 2
  submittedAt: number;
}

interface TeamResult {
  teamIndex: number;
  leader: Student;
  members: Student[];
}

function parseBelbinJsonItems(
  raw: string
): Student[] {
  const parsed = JSON.parse(raw);
  const list = Array.isArray(parsed) ? parsed : [];
  const usedIds = new Set<string>();
  const result: Student[] = [];

  list.forEach(
    (
      item: { id?: string; sid?: string; name?: string; cat?: BelbinCat; role?: string },
      idx: number
    ) => {
      if (!item || typeof item !== 'object') return;
      const rawId = String(item.sid ?? item.id ?? '').trim();
      const rawName = String(item.name ?? '').trim();
      if (!rawId && !rawName) return;

      let id = rawId || `S${String(idx + 1).padStart(2, '0')}`;
      if (usedIds.has(id)) {
        id = `${id}_${idx + 1}`;
      }
      usedIds.add(id);

      const resolved = resolveBelbinRole(item.role, item.cat);
      result.push({
        id,
        name: rawName || id,
        ...(resolved.belbinCat ? { belbinCat: resolved.belbinCat } : {}),
        ...(resolved.belbinRole ? { belbinRole: resolved.belbinRole } : {}),
      });
    }
  );

  return result;
}

function parseRosterText(raw: string): Student[] {
  const cleaned = raw.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return [];

  if (cleaned.startsWith('[')) {
    try {
      const fromJson = parseBelbinJsonItems(cleaned);
      if (fromJson.length > 0) return fromJson;
    } catch {
      // fall through to text parsing
    }
  }

  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 1 && !lines[0].includes('\t') && lines[0].includes(',')) {
    const names = lines[0]
      .split(',')
      .map((s) => s.replace(/^["']|["']$/g, '').trim())
      .filter(Boolean);
    return names.map((name, i) => ({
      id: `S${String(i + 1).padStart(2, '0')}`,
      name,
    }));
  }

  const headerPattern = /^(학번|번호|연번|id|sid|no\.?|이름|성명|학생명|name|student)$/i;
  const usedIds = new Set<string>();
  const students: Student[] = [];

  lines.forEach((line, lineIdx) => {
    const delimiter = line.includes('\t') ? '\t' : ',';
    const cols = line
      .split(delimiter)
      .map((c) => c.replace(/^["']|["']$/g, '').trim())
      .filter((c, i) => i < 4 && c.length > 0);

    if (cols.length === 0) return;
    if (lineIdx === 0 && cols.some((c) => headerPattern.test(c))) {
      return;
    }

    let id: string;
    let name: string;
    let extraRole: { belbinCat?: BelbinCat; belbinRole?: string } = {};

    if (cols.length === 1) {
      id = `S${String(students.length + 1).padStart(2, '0')}`;
      name = cols[0];
    } else {
      id = cols[0] || `S${String(students.length + 1).padStart(2, '0')}`;
      name = cols[1] || cols[0];
      if (cols.length >= 3) {
        const maybeCat = cols[2] as BelbinCat;
        const maybeRole = cols[3] || cols[2];
        extraRole = resolveBelbinRole(maybeRole, BELBIN_LABEL[maybeCat] ? maybeCat : undefined);
      }
    }

    if (usedIds.has(id)) {
      id = `${id}_${students.length + 1}`;
    }
    usedIds.add(id);

    students.push({
      id,
      name,
      ...(extraRole.belbinCat ? { belbinCat: extraRole.belbinCat } : {}),
      ...(extraRole.belbinRole ? { belbinRole: extraRole.belbinRole } : {}),
    });
  });

  return students;
}

const STORAGE_KEY = 'kdragon_team_builder_v2';

function generateSessionId(): string {
  return `KTB-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}

function loadSavedState(): {
  sessionId: string;
  students: Student[];
  responses: Record<string, SurveyResponse>;
  teams: TeamResult[];
} {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      return {
        sessionId: typeof parsed.sessionId === 'string' && parsed.sessionId.trim()
          ? parsed.sessionId.trim()
          : generateSessionId(),
        students: Array.isArray(parsed.students) ? parsed.students : [],
        responses: parsed.responses && typeof parsed.responses === 'object' ? parsed.responses : {},
        teams: Array.isArray(parsed.teams) ? parsed.teams : [],
      };
    }
  } catch {
    // ignore corrupted storage
  }
  return { sessionId: generateSessionId(), students: [], responses: {}, teams: [] };
}

const BELBIN_LABEL: Record<BelbinCat, { name: string; badge: string }> = {
  act: { name: '행동 중심', badge: 'badge-crimson' },
  think: { name: '사고 중심', badge: 'badge-blue' },
  people: { name: '사람 중심', badge: 'badge-green' },
};

const BELBIN_ROLES: { key: string; name: string; cat: BelbinCat }[] = [
  { key: 'driver', name: '추진자', cat: 'act' },
  { key: 'doer', name: '실행자', cat: 'act' },
  { key: 'finisher', name: '완성자', cat: 'act' },
  { key: 'inventor', name: '발명가', cat: 'think' },
  { key: 'judge', name: '평가자', cat: 'think' },
  { key: 'expert', name: '전문가', cat: 'think' },
  { key: 'leader', name: '조정자', cat: 'people' },
  { key: 'worker', name: '팀워커', cat: 'people' },
  { key: 'scout', name: '탐색자', cat: 'people' },
];

const BELBIN_ROLE_BY_KEY: Record<string, { name: string; cat: BelbinCat }> = Object.fromEntries(
  BELBIN_ROLES.map((r) => [r.key, { name: r.name, cat: r.cat }])
);

function resolveBelbinRole(
  rawRole?: string,
  rawCat?: BelbinCat
): { belbinCat?: BelbinCat; belbinRole?: string } {
  const trimmed = rawRole?.trim();
  if (trimmed) {
    const byKey = BELBIN_ROLE_BY_KEY[trimmed.toLowerCase()];
    if (byKey) {
      return {
        belbinCat: rawCat && BELBIN_LABEL[rawCat] ? rawCat : byKey.cat,
        belbinRole: byKey.name,
      };
    }
    const byName = BELBIN_ROLES.find((r) => r.name === trimmed);
    if (byName) {
      return {
        belbinCat: rawCat && BELBIN_LABEL[rawCat] ? rawCat : byName.cat,
        belbinRole: byName.name,
      };
    }
  }
  if (rawCat && BELBIN_LABEL[rawCat]) {
    return {
      belbinCat: rawCat,
      belbinRole: trimmed || BELBIN_LABEL[rawCat].name,
    };
  }
  return {};
}

function formatBelbinRole(role?: string, cat?: BelbinCat): string {
  const resolved = resolveBelbinRole(role, cat);
  return resolved.belbinRole || (cat && BELBIN_LABEL[cat]?.name) || '';
}

function createDemoDataset(): { students: Student[]; responses: Record<string, SurveyResponse> } {
  const cats: BelbinCat[] = ['act', 'think', 'people'];
  const roles: Record<BelbinCat, string[]> = {
    act: ['추진자', '실행자', '완성자'],
    think: ['발명가', '평가자', '전문가'],
    people: ['조정자', '팀워커', '탐색자'],
  };
  const students: Student[] = Array.from({ length: 20 }, (_, i) => {
    const code = `S${String(i + 1).padStart(2, '0')}`;
    const cat = cats[i % 3];
    const roleList = roles[cat];
    return {
      id: code,
      name: `${code} 학생`,
      belbinCat: cat,
      belbinRole: roleList[i % roleList.length],
    };
  });

  const responses: Record<string, SurveyResponse> = {};
  students.forEach((s, idx) => {
    const pick = (offset: number) => students[(idx + offset) % students.length].id;
    responses[s.id] = {
      studentId: s.id,
      leaderVotes: [students[idx % 4].id, pick(1)],
      wanted: [pick(2), pick(5)],
      avoided: [pick(10)],
      submittedAt: Date.now() - idx * 1000,
    };
  });
  return { students, responses };
}

function buildBalancedTeams(
  students: Student[],
  responses: Record<string, SurveyResponse>,
  teamCount: number
): TeamResult[] {
  if (students.length === 0) return [];
  const k = Math.max(2, Math.min(8, teamCount, students.length));

  // 1. Count leader votes
  const voteCounts: Record<string, number> = {};
  students.forEach((s) => (voteCounts[s.id] = 0));
  Object.values(responses).forEach((r) => {
    r.leaderVotes.forEach((id) => {
      if (voteCounts[id] !== undefined) voteCounts[id] += 1;
    });
  });

  // 2. Pick top k voted students as leaders
  const sortedByVotes = [...students].sort(
    (a, b) => (voteCounts[b.id] || 0) - (voteCounts[a.id] || 0)
  );
  const leaders = sortedByVotes.slice(0, k);
  const leaderIds = new Set(leaders.map((l) => l.id));
  const remaining = students.filter((s) => !leaderIds.has(s.id));

  const teams: TeamResult[] = leaders.map((leader, idx) => ({
    teamIndex: idx + 1,
    leader,
    members: [leader],
  }));

  // 3. Greedy 3-axis scoring: (avoid penalty) + (wanted bonus) + (Belbin diversity bonus) + (size balance)
  for (const student of remaining) {
    const resp = responses[student.id];
    let bestTeam = teams[0];
    let bestScore = -Infinity;

    for (const team of teams) {
      let score = -team.members.length * 10; // balance team sizes
      for (const m of team.members) {
        const mResp = responses[m.id];
        // Avoid check (bidirectional heavy penalty)
        if (resp?.avoided.includes(m.id) || mResp?.avoided.includes(student.id)) {
          score -= 1000;
        }
        // Wanted check (bidirectional bonus)
        if (resp?.wanted.includes(m.id)) score += 30;
        if (mResp?.wanted.includes(student.id)) score += 25;
      }
      // Belbin diversity bonus
      if (student.belbinCat) {
        const hasSameCat = team.members.some((m) => m.belbinCat === student.belbinCat);
        if (!hasSameCat) score += 20;
      }
      if (score > bestScore) {
        bestScore = score;
        bestTeam = team;
      }
    }
    bestTeam.members.push(student);
  }

  return teams;
}

export default function App() {
  const urlParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const isStudentLocked = urlParams.get('mode') === 'student';
  const urlSessionId = urlParams.get('session')?.trim() || '';

  const initialData = useMemo(() => loadSavedState(), []);
  const [sessionId, setSessionId] = useState<string>(initialData.sessionId);
  const [mode, setMode] = useState<'teacher' | 'student' | 'present'>(
    isStudentLocked ? 'student' : 'teacher'
  );
  const [isBoardDark, setIsBoardDark] = useState(false);
  const [students, setStudents] = useState<Student[]>(initialData.students);
  const [responses, setResponses] = useState<Record<string, SurveyResponse>>(initialData.responses);
  const [teamCount, setTeamCount] = useState(4);
  const [teams, setTeams] = useState<TeamResult[]>(initialData.teams);

  // Bulk import & Belbin JSON import
  const [bulkText, setBulkText] = useState('');
  const [belbinJsonText, setBelbinJsonText] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const rosterFileInputRef = useRef<HTMLInputElement | null>(null);

  // Inspection & QR Share modals
  const [inspectStudentId, setInspectStudentId] = useState<string | null>(null);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  // Student survey state
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [myLeaders, setMyLeaders] = useState<string[]>([]);
  const [myWanted, setMyWanted] = useState<string[]>([]);
  const [myAvoided, setMyAvoided] = useState<string[]>([]);
  const [studentSubmittedName, setStudentSubmittedName] = useState<string | null>(null);

  const activeSessionId = urlSessionId || sessionId;
  const studentShareUrl = useMemo(() => {
    const base = `${window.location.origin}${window.location.pathname}`;
    return `${base}?mode=student&session=${encodeURIComponent(sessionId)}`;
  }, [sessionId]);

  useEffect(() => {
    document.body.classList.toggle('board-dark', isBoardDark);
    return () => document.body.classList.remove('board-dark');
  }, [isBoardDark]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ sessionId, students, responses, teams })
      );
    } catch {
      // ignore quota/private-mode errors
    }
  }, [sessionId, students, responses, teams]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY || !e.newValue) return;
      try {
        const parsed = JSON.parse(e.newValue);
        if (typeof parsed.sessionId === 'string' && parsed.sessionId.trim()) {
          setSessionId(parsed.sessionId.trim());
        }
        if (Array.isArray(parsed.students)) setStudents(parsed.students);
        if (parsed.responses && typeof parsed.responses === 'object') {
          setResponses(parsed.responses);
        }
        if (Array.isArray(parsed.teams)) setTeams(parsed.teams);
      } catch {
        // ignore
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    if (!qrModalOpen) return;
    let active = true;
    QRCode.toDataURL(studentShareUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#241C18', light: '#FFFDF8' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [qrModalOpen, studentShareUrl]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2600);
  };

  const voteMap = useMemo(() => {
    const map: Record<string, string[]> = {};
    students.forEach((s) => (map[s.id] = []));
    Object.values(responses).forEach((r) => {
      r.leaderVotes.forEach((targetId) => {
        if (map[targetId]) map[targetId].push(r.studentId);
      });
    });
    return map;
  }, [students, responses]);

  const handleBulkImport = () => {
    const created = parseRosterText(bulkText);
    if (created.length < 2) {
      showToast('최소 2명 이상의 명단을 입력해주세요.');
      return;
    }
    const belbinCount = created.filter((s) => s.belbinCat).length;
    setStudents(created);
    setResponses({});
    setTeams([]);
    setBulkText('');
    showToast(
      belbinCount > 0
        ? `${created.length}명 명단과 벨빈 역할 ${belbinCount}건이 바로 등록되었습니다!`
        : `${created.length}명 명단이 등록되었습니다.`
    );
  };

  const handleRosterFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const created = parseRosterText(content);
      if (created.length < 2) {
        showToast('파일에서 최소 2명 이상의 명단을 찾지 못했습니다. (CSV/TXT/JSON 지원)');
        return;
      }
      const belbinCount = created.filter((s) => s.belbinCat).length;
      setStudents(created);
      setResponses({});
      setTeams([]);
      showToast(
        belbinCount > 0
          ? `'${file.name}'에서 ${created.length}명 명단과 벨빈 역할 ${belbinCount}건을 불러왔습니다!`
          : `'${file.name}'에서 ${created.length}명 명단을 바로 불러왔습니다!`
      );
    };
    reader.onerror = () => {
      showToast('파일을 읽는 중 오류가 발생했습니다.');
    };
    reader.readAsText(file, 'UTF-8');
  };

  const handleLoadDemo = () => {
    const demo = createDemoDataset();
    setStudents(demo.students);
    setResponses(demo.responses);
    setTeams([]);
    showToast('비식별 시연 데이터(S01~S20)와 설문·벨빈 역할을 불러왔습니다.');
  };

  const handleImportBelbin = () => {
    try {
      const imported = parseBelbinJsonItems(belbinJsonText);
      if (imported.length === 0) throw new Error('empty');

      // 명단이 비어 있으면 앱8 JSON에서 명단 + 벨빈 역할을 한 번에 생성
      if (students.length === 0) {
        setStudents(imported);
        setResponses({});
        setTeams([]);
        setBelbinJsonText('');
        showToast(`앱8 JSON에서 ${imported.length}명 명단과 벨빈 역할을 바로 불러왔습니다!`);
        return;
      }

      let matched = 0;
      const matchedKeys = new Set<string>();
      const nextStudents = students.map((s) => {
        const hit = imported.find((item) => item.id === s.id || item.name === s.name);
        if (hit) {
          matchedKeys.add(hit.id);
          if (hit.belbinCat) {
            matched += 1;
            return { ...s, belbinCat: hit.belbinCat, belbinRole: hit.belbinRole };
          }
        }
        return s;
      });

      const addedStudents = imported.filter(
        (item) =>
          !matchedKeys.has(item.id) &&
          !nextStudents.some((s) => s.id === item.id || s.name === item.name)
      );
      const mergedStudents = [...nextStudents, ...addedStudents];

      setStudents(mergedStudents);
      setTeams((prev) =>
        prev.map((t) => {
          const syncStudent = (st: Student) => mergedStudents.find((ns) => ns.id === st.id) || st;
          return {
            ...t,
            leader: syncStudent(t.leader),
            members: t.members.map(syncStudent),
          };
        })
      );
      setBelbinJsonText('');

      if (addedStudents.length > 0 && matched > 0) {
        showToast(`벨빈 역할 ${matched}건 연동 + 신규 명단 ${addedStudents.length}명 자동 추가 완료!`);
      } else if (addedStudents.length > 0) {
        showToast(`앱8 JSON에서 신규 명단 ${addedStudents.length}명과 벨빈 역할을 추가했습니다!`);
      } else {
        showToast(`벨빈 역할 나침반 데이터 ${matched}건이 한글 역할명으로 연동되었습니다!`);
      }
    } catch {
      showToast('올바른 JSON 형식이 아닙니다. 앱8(팀 역할 나침반)에서 복사한 JSON을 붙여넣어 주세요.');
    }
  };

  const handleSetStudentBelbin = (studentId: string, roleKey: string) => {
    const resolved = roleKey ? resolveBelbinRole(roleKey) : {};
    const updateStudent = (s: Student): Student =>
      s.id === studentId
        ? { ...s, belbinCat: resolved.belbinCat, belbinRole: resolved.belbinRole }
        : s;

    setStudents((prev) => prev.map(updateStudent));
    setTeams((prev) =>
      prev.map((t) => ({
        ...t,
        leader: updateStudent(t.leader),
        members: t.members.map(updateStudent),
      }))
    );

    const targetName = students.find((s) => s.id === studentId)?.name || studentId;
    if (resolved.belbinRole && resolved.belbinCat) {
      showToast(`${targetName}의 벨빈 역할을 '${resolved.belbinRole} (${BELBIN_LABEL[resolved.belbinCat].name})'로 설정했습니다.`);
    } else {
      showToast(`${targetName}의 벨빈 역할 지정을 해제했습니다.`);
    }
  };

  const handleGenerateTeams = () => {
    const generated = buildBalancedTeams(students, responses, teamCount);
    setTeams(generated);
    showToast(`${generated.length}개 팀이 3축 균형(팀장·관계·벨빈)으로 편성되었습니다!`);
  };

  const handleResetAll = () => {
    if (!window.confirm('명단·설문·편성 결과를 모두 초기화할까요?')) return;
    setSessionId(generateSessionId());
    setStudents([]);
    setResponses({});
    setTeams([]);
    localStorage.removeItem(STORAGE_KEY);
    showToast('초기화되었으며 새 세션 코드가 발급되었습니다.');
  };

  const handleRegenerateSession = () => {
    const nextId = generateSessionId();
    setSessionId(nextId);
    showToast(`새 학생 설문 세션(${nextId})이 발급되었습니다.`);
  };

  const handleCopyStudentLink = () => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(studentShareUrl)
        .then(() => showToast('학생 전용 설문 링크가 복사되었습니다!'))
        .catch(() => showToast('링크 복사에 실패했습니다. 주소창에서 직접 복사해주세요.'));
    } else {
      showToast('이 브라우저 환경에서는 자동 클립보드 복사가 지원되지 않습니다.');
    }
  };

  const toggleItem = (list: string[], id: string, limit: number, setter: (v: string[]) => void) => {
    if (list.includes(id)) {
      setter(list.filter((x) => x !== id));
    } else if (list.length < limit) {
      setter([...list, id]);
    } else {
      showToast(`최대 ${limit}명까지 선택할 수 있습니다.`);
    }
  };

  const handleSubmitSurvey = () => {
    if (!selectedStudentId) {
      showToast('먼저 본인 이름(ID)을 선택해주세요.');
      return;
    }
    if (myLeaders.length < 1) {
      showToast('팀장 후보를 1~2명 선택해주세요 (본인 선택 가능).');
      return;
    }
    const submittedName = students.find((s) => s.id === selectedStudentId)?.name || selectedStudentId;
    setResponses((prev) => ({
      ...prev,
      [selectedStudentId]: {
        studentId: selectedStudentId,
        leaderVotes: myLeaders,
        wanted: myWanted,
        avoided: myAvoided,
        submittedAt: Date.now(),
      },
    }));
    setSelectedStudentId('');
    setMyLeaders([]);
    setMyWanted([]);
    setMyAvoided([]);
    if (isStudentLocked) {
      setStudentSubmittedName(submittedName);
    }
    showToast('원스톱 설문이 안전하게 제출되었습니다!');
  };

  const handleSelectStudent = (nextId: string) => {
    setSelectedStudentId(nextId);
    // 학생 잠금 모드에서는 타 학생 기존 선택값이 노출되지 않도록 항상 빈 상태로 시작
    if (isStudentLocked) {
      setMyLeaders([]);
      setMyWanted([]);
      setMyAvoided([]);
      return;
    }
    const existing = nextId ? responses[nextId] : undefined;
    if (existing) {
      setMyLeaders(existing.leaderVotes);
      setMyWanted(existing.wanted);
      setMyAvoided(existing.avoided);
    } else {
      setMyLeaders([]);
      setMyWanted([]);
      setMyAvoided([]);
    }
  };

  const handleCopyPresentation = () => {
    const text = teams
      .map(
        (t) =>
          `[${t.teamIndex}조] 팀장: ${t.leader.name} | 팀원: ${t.members
            .map((m) => {
              const roleLabel = formatBelbinRole(m.belbinRole, m.belbinCat);
              return roleLabel ? `${m.name}(${roleLabel})` : m.name;
            })
            .join(', ')}`
      )
      .join('\n');
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => showToast('교실 발표용 팀 편성표가 복사되었습니다!'))
        .catch(() => showToast('클립보드 복사에 실패했습니다. 브라우저 권한을 확인해주세요.'));
    } else {
      showToast('이 브라우저 환경에서는 자동 클립보드 복사가 지원되지 않습니다.');
    }
  };

  const studentName = (id: string) => students.find((s) => s.id === id)?.name || id;
  const inspectedStudent = students.find((s) => s.id === inspectStudentId);
  const inspectedResponse = inspectStudentId ? responses[inspectStudentId] : undefined;

  return (
    <div className="page-shell">
      <div className="top-ribbon" aria-hidden="true">
        <span /><span /><span /><span />
      </div>

      <header className="site-header">
        <div className="container">
          <div className="header-row">
            <div className="brand-lockup">
              <img src="/brand/emblem_icon.png" alt="KDRAGON 엠블럼" className="brand-emblem" />
              <div className="brand-titles">
                <div className="brand-title-line">
                  <span className="brand-name">KDRAGON 원팀 빌더</span>
                  <span className="pixel-tag">ONE-TEAM BUILDER</span>
                </div>
                <div className="brand-sub">리더십 · 관계 · 벨빈 역할 3축 균형 모둠 편성기</div>
              </div>
            </div>

            <div className="header-actions">
              {!isStudentLocked && (
                <button
                  className="btn btn-sm btn-gold"
                  onClick={() => setQrModalOpen(true)}
                  title="학생 전용 QR 코드 및 설문 링크 발급"
                >
                  <QrCode className="w-4 h-4" />
                  <span>학생 QR · 링크</span>
                </button>
              )}
              <button
                className="btn btn-sm"
                onClick={() => setIsBoardDark((v) => !v)}
                title="교실 전자칠판 모드 전환"
              >
                <Monitor className="w-4 h-4" />
                <span>{isBoardDark ? '종이 모드' : '전자칠판'}</span>
              </button>
              {!isStudentLocked && (
                <button className="btn btn-sm" onClick={handleResetAll} title="전체 초기화">
                  <RotateCcw className="w-4 h-4" />
                  <span className="hidden sm:inline">초기화</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {isStudentLocked ? (
          <div className="role-bar-wrap">
            <div className="container">
              <div className="role-bar">
                <span className="badge badge-crimson">
                  <Lock className="w-3.5 h-3.5" /> 학생 전용 비밀 설문 모드 (교사 화면 잠금)
                </span>
                <span className="badge badge-gold">세션 {activeSessionId}</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="role-bar-wrap">
            <div className="container">
              <div className="role-bar">
                <div className="role-tabs">
                  <button
                    className={`role-tab ${mode === 'teacher' ? 'active' : ''}`}
                    onClick={() => setMode('teacher')}
                  >
                    <Users className="w-4 h-4" /> 교사 대시보드
                  </button>
                  <button
                    className={`role-tab ${mode === 'student' ? 'active' : ''}`}
                    data-role="student"
                    onClick={() => setMode('student')}
                  >
                    <ShieldCheck className="w-4 h-4" /> 학생 원스톱 설문 (미리보기)
                  </button>
                  <button
                    className={`role-tab ${mode === 'present' ? 'active' : ''}`}
                    data-role="parent"
                    onClick={() => setMode('present')}
                  >
                    <Presentation className="w-4 h-4" /> 교실 발표용 뷰
                  </button>
                </div>
                <span className="badge badge-gold">
                  등록 {students.length}명 · 응답 {Object.keys(responses).length}명
                </span>
              </div>
            </div>
          </div>
        )}
      </header>

      <main className="main-content">
        <div className="container stack-lg">
          {!isStudentLocked && mode === 'teacher' && (
            <>
              {/* Hero Banner */}
              <section className="retro-banner">
                <div className="hero-grid">
                  <div>
                    <span className="badge badge-crimson">TEACHER CONSOLE · ZERO-LEAK</span>
                    <h1 className="hero-title">3축 균형으로 갈등 없는 프로젝트 팀 편성</h1>
                    <p className="hero-lead">
                      팀장 투표(1~2명) · 선호(4명)/회피(2명) · 앱8(팀 역할 나침반) 벨빈 유형을 결합해
                      수업에 바로 쓸 수 있는 최적 모둠을 구성합니다.
                    </p>
                    <div className="flex-wrap">
                      <button className="btn btn-crimson" onClick={handleLoadDemo}>
                        <Sparkles className="w-4 h-4" /> 비식별 시연 데이터(S01~S20) 불러오기
                      </button>
                      <button
                        className="btn btn-gold"
                        disabled={students.length < 2}
                        onClick={() => setQrModalOpen(true)}
                      >
                        <QrCode className="w-4 h-4" /> 학생 설문 QR · 링크 배포
                      </button>
                      <button
                        className="btn btn-green"
                        disabled={students.length < 2}
                        onClick={handleGenerateTeams}
                      >
                        <Users className="w-4 h-4" /> {teamCount}개 팀 자동 편성하기
                      </button>
                    </div>
                  </div>
                  <div className="mascot-stage">
                    <img src="/brand/mascot_teacher.png" alt="KDRAGON 교사 마스코트" />
                    <div className="fw-800 text-sm">교사용 비밀 대시보드</div>
                    <div className="text-xs muted">선호·회피 정보는 발표용 뷰에 절대 노출되지 않습니다.</div>
                  </div>
                </div>
              </section>

              {/* Step 1 & 2: Bulk Roster + Belbin JSON */}
              <div className="grid-2">
                <section className="retro-card stack-sm">
                  <div className="flex-between">
                    <h2 className="section-title" style={{ margin: 0 }}>1. 명단 등록 & 파일 불러오기</h2>
                    <span className="badge badge-blue">엑셀·CSV·JSON</span>
                  </div>
                  <textarea
                    className="textarea"
                    placeholder="엑셀 복사(학번/이름), 쉼표·줄바꿈 명단, 또는 앱8 JSON을 붙여넣거나 아래에서 파일을 바로 불러오세요."
                    value={bulkText}
                    onChange={(e) => setBulkText(e.target.value)}
                  />
                  <input
                    ref={rosterFileInputRef}
                    type="file"
                    accept=".csv,.tsv,.txt,.json"
                    style={{ display: 'none' }}
                    onChange={handleRosterFileChange}
                  />
                  <div className="flex-wrap">
                    <button className="btn btn-blue" onClick={handleBulkImport}>
                      <Upload className="w-4 h-4" /> 붙여넣기 등록
                    </button>
                    <button
                      className="btn"
                      onClick={() => rosterFileInputRef.current?.click()}
                    >
                      <FileUp className="w-4 h-4" /> 파일 불러오기 (.csv/.txt/.json)
                    </button>
                  </div>
                </section>

                <section className="retro-card stack-sm">
                  <div className="flex-between">
                    <h2 className="section-title" style={{ margin: 0 }}>2. 벨빈 역할 나침반(앱8) 연동</h2>
                    <span className="badge badge-green">명단+역할 동시 연동</span>
                  </div>
                  <textarea
                    className="textarea"
                    placeholder='앱8(KDRAGON 팀 역할 나침반) JSON을 붙여넣으세요. 명단이 비어 있으면 명단과 역할을 한 번에 불러옵니다.'
                    value={belbinJsonText}
                    onChange={(e) => setBelbinJsonText(e.target.value)}
                  />
                  <div className="flex-between">
                    <label className="text-sm fw-700">
                      편성 팀 수:
                      <select
                        className="select"
                        style={{ width: 'auto', marginLeft: 8 }}
                        value={teamCount}
                        onChange={(e) => setTeamCount(Number(e.target.value))}
                      >
                        {[2, 3, 4, 5, 6, 7, 8].map((n) => (
                          <option key={n} value={n}>{n}개 팀</option>
                        ))}
                      </select>
                    </label>
                    <button className="btn btn-green" onClick={handleImportBelbin}>
                      벨빈 JSON 적용
                    </button>
                  </div>
                </section>
              </div>

              {/* Survey Status & Bidirectional Vote Inspection */}
              {students.length > 0 && (
                <section className="retro-card stack-md">
                  <div className="section-head" style={{ marginBottom: 4 }}>
                    <div>
                      <h2 className="section-title">의견 수집 & 실시간 팀장 투표 현황</h2>
                      <p className="section-desc">학생 카드를 클릭하면 투표·선호/회피 양방향 확인과 벨빈 역할 수동 지정·수정이 가능합니다.</p>
                    </div>
                  </div>
                  <div className="grid-4">
                    {students.map((s) => {
                      const hasResp = Boolean(responses[s.id]);
                      const votes = voteMap[s.id]?.length || 0;
                      return (
                        <button
                          key={s.id}
                          onClick={() => setInspectStudentId(s.id)}
                          className="retro-card-soft text-left"
                          style={{
                            cursor: 'pointer',
                            borderColor: hasResp ? 'var(--green)' : 'var(--border-warm)',
                          }}
                        >
                          <div className="flex-between">
                            <span className="fw-800">{s.name}</span>
                            {votes > 0 && <span className="badge badge-gold">팀장 {votes}표</span>}
                          </div>
                          <div className="flex-wrap" style={{ marginTop: 6 }}>
                            <span className={`badge ${hasResp ? 'badge-green' : 'badge-crimson'}`}>
                              {hasResp ? '제출 완료' : '미제출'}
                            </span>
                            {s.belbinCat && (
                              <span className={`badge ${BELBIN_LABEL[s.belbinCat].badge}`}>
                                {formatBelbinRole(s.belbinRole, s.belbinCat)}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Generated Teams Preview */}
              {teams.length > 0 && (
                <section className="retro-card stack-md">
                  <div className="flex-between">
                    <h2 className="section-title" style={{ margin: 0 }}>편성 결과 ({teams.length}개 팀)</h2>
                    <div className="flex-wrap">
                      <button className="btn btn-sm" onClick={handleCopyPresentation}>
                        <ClipboardCopy className="w-4 h-4" /> 결과 복사
                      </button>
                      <button className="btn btn-sm btn-blue" onClick={() => setMode('present')}>
                        <Presentation className="w-4 h-4" /> 교실 발표용 뷰로 보기
                      </button>
                    </div>
                  </div>
                  <div className="grid-2">
                    {teams.map((t) => (
                      <div key={t.teamIndex} className="lesson-card">
                        <div className="flex-between">
                          <span className="pixel-tag">TEAM {t.teamIndex}</span>
                          <span className="badge badge-gold">팀장: {t.leader.name}</span>
                        </div>
                        <div className="flex-wrap">
                          {t.members.map((m) => (
                            <span
                              key={m.id}
                              className={`badge ${m.id === t.leader.id ? 'badge-crimson' : 'badge-ink'}`}
                            >
                              {m.id === t.leader.id ? '👑 ' : ''}{m.name}
                              {formatBelbinRole(m.belbinRole, m.belbinCat)
                                ? ` · ${formatBelbinRole(m.belbinRole, m.belbinCat)}`
                                : ''}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}

          {(isStudentLocked || mode === 'student') && (
            <section className="retro-card stack-md">
              {isStudentLocked && studentSubmittedName ? (
                <div className="stack-md" style={{ textAlign: 'center', padding: '20px 8px' }}>
                  <img
                    src="/brand/mascot_cheer.png"
                    alt="제출 완료 마스코트"
                    style={{ width: 96, height: 96, objectFit: 'contain', margin: '0 auto' }}
                  />
                  <h2 className="section-title" style={{ margin: 0 }}>
                    {studentSubmittedName}의 설문이 안전하게 제출되었습니다!
                  </h2>
                  <p className="text-sm muted" style={{ margin: 0 }}>
                    응답 내용은 선생님 화면에만 전달됩니다. 창을 닫아도 됩니다.
                  </p>
                  <div style={{ display: 'flex', justifyContent: 'center' }}>
                    <button
                      className="btn btn-blue"
                      onClick={() => setStudentSubmittedName(null)}
                    >
                      다른 학생 설문 입력하기 (공용 태블릿용)
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="coach-bubble">
                    <img src="/brand/mascot_counsel.png" alt="KDRAGON 상담 마스코트" className="coach-avatar" />
                    <div>
                      <div className="fw-800" style={{ color: 'var(--crimson)' }}>
                        선생님만 확인하는 비밀 원스톱 설문입니다
                      </div>
                      <div className="text-sm muted">
                        팀장 후보 1~2명(본인 선택 가능), 함께하고 싶은 친구 최대 4명, 피하고 싶은 친구 최대 2명을 솔직하게 선택해주세요.
                      </div>
                    </div>
                  </div>

                  {students.length === 0 ? (
                    <div className="text-sm muted">
                      {isStudentLocked
                        ? '아직 선생님이 학급 명단을 열지 않았습니다. 선생님 안내 후 다시 새로고침해 주세요.'
                        : '먼저 교사 대시보드에서 명단을 등록하거나 시연 데이터를 불러와 주세요.'}
                    </div>
                  ) : (
                    <>
                      <div className="field">
                        <label>1. 본인 선택</label>
                        <select
                          className="select"
                          value={selectedStudentId}
                          onChange={(e) => handleSelectStudent(e.target.value)}
                        >
                          <option value="">-- 본인 이름(ID)을 선택하세요 --</option>
                          {students.map((s) => (
                            <option key={s.id} value={s.id}>{s.name}</option>
                          ))}
                        </select>
                      </div>

                      {selectedStudentId && (
                        <>
                          <div className="stack-sm">
                            <div className="fw-800 text-sm">2. 팀장 후보 투표 ({myLeaders.length}/2 · 본인 투표 가능)</div>
                            <div className="flex-wrap">
                              {students.map((s) => (
                                <button
                                  key={s.id}
                                  className={`btn btn-sm ${myLeaders.includes(s.id) ? 'btn-gold' : ''}`}
                                  onClick={() => toggleItem(myLeaders, s.id, 2, setMyLeaders)}
                                >
                                  {s.name}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="stack-sm">
                            <div className="fw-800 text-sm" style={{ color: 'var(--blue)' }}>
                              3. 함께하고 싶은 친구 ({myWanted.length}/4)
                            </div>
                            <div className="flex-wrap">
                              {students
                                .filter((s) => s.id !== selectedStudentId && !myAvoided.includes(s.id))
                                .map((s) => (
                                  <button
                                    key={s.id}
                                    className={`btn btn-sm ${myWanted.includes(s.id) ? 'btn-blue' : ''}`}
                                    onClick={() => toggleItem(myWanted, s.id, 4, setMyWanted)}
                                  >
                                    {s.name}
                                  </button>
                                ))}
                            </div>
                          </div>

                          <div className="stack-sm">
                            <div className="fw-800 text-sm" style={{ color: 'var(--crimson)' }}>
                              4. 피하고 싶은 친구 ({myAvoided.length}/2 · 비밀 보장)
                            </div>
                            <div className="flex-wrap">
                              {students
                                .filter((s) => s.id !== selectedStudentId && !myWanted.includes(s.id))
                                .map((s) => (
                                  <button
                                    key={s.id}
                                    className={`btn btn-sm ${myAvoided.includes(s.id) ? 'btn-crimson' : ''}`}
                                    onClick={() => toggleItem(myAvoided, s.id, 2, setMyAvoided)}
                                  >
                                    {s.name}
                                  </button>
                                ))}
                            </div>
                          </div>

                          <button className="btn btn-green" onClick={handleSubmitSurvey}>
                            <CheckCircle2 className="w-4 h-4" /> 원스톱 설문 제출하기
                          </button>
                        </>
                      )}
                    </>
                  )}
                </>
              )}
            </section>
          )}

          {!isStudentLocked && mode === 'present' && (
            <section className="retro-banner stack-md">
              <div className="flex-between">
                <div className="flex items-center gap-3">
                  <img src="/brand/mascot_cheer.png" alt="축하 마스코트" style={{ width: 64, height: 64, objectFit: 'contain' }} />
                  <div>
                    <span className="pixel-tag">CLASSROOM BOARD VIEW</span>
                    <h1 className="hero-title" style={{ margin: '4px 0 0' }}>우리 반 프로젝트 모둠 발표</h1>
                  </div>
                </div>
                {teams.length > 0 && (
                  <button className="btn btn-gold" onClick={handleCopyPresentation}>
                    <ClipboardCopy className="w-4 h-4" /> 편성표 복사
                  </button>
                )}
              </div>

              {teams.length === 0 ? (
                <p className="muted">아직 편성된 팀이 없습니다. 교사 대시보드에서 자동 편성을 실행해주세요.</p>
              ) : (
                <div className="grid-2">
                  {teams.map((t) => (
                    <div key={t.teamIndex} className="retro-card stack-sm">
                      <div className="flex-between">
                        <span className="pixel-tag">TEAM {t.teamIndex}</span>
                        <span className="badge badge-crimson">👑 팀장: {t.leader.name}</span>
                      </div>
                      <div className="flex-wrap">
                        {t.members.map((m) => (
                          <span key={m.id} className="badge badge-gold">
                            {m.name} {formatBelbinRole(m.belbinRole, m.belbinCat) ? `(${formatBelbinRole(m.belbinRole, m.belbinCat)})` : ''}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      </main>

      {/* Bidirectional Inspection Modal (Teacher Only) */}
      {!isStudentLocked && inspectedStudent && (
        <div className="modal-backdrop" onClick={() => setInspectStudentId(null)}>
          <div className="modal-panel stack-md" onClick={(e) => e.stopPropagation()}>
            <div className="flex-between">
              <h3 className="section-title" style={{ margin: 0 }}>{inspectedStudent.name} 상세 현황</h3>
              <button className="btn btn-sm" onClick={() => setInspectStudentId(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="retro-card-soft stack-sm">
              <div className="flex-between">
                <label className="fw-700 text-sm" htmlFor="manual-belbin-select">
                  벨빈 역할 설정 (수동 지정·수정)
                </label>
                {inspectedStudent.belbinCat && (
                  <span className={`badge ${BELBIN_LABEL[inspectedStudent.belbinCat].badge}`}>
                    {BELBIN_LABEL[inspectedStudent.belbinCat].name} · {formatBelbinRole(inspectedStudent.belbinRole, inspectedStudent.belbinCat)}
                  </span>
                )}
              </div>
              <select
                id="manual-belbin-select"
                className="select"
                value={
                  BELBIN_ROLES.find(
                    (r) =>
                      r.key === inspectedStudent.belbinRole?.toLowerCase() ||
                      r.name === formatBelbinRole(inspectedStudent.belbinRole, inspectedStudent.belbinCat)
                  )?.key || ''
                }
                onChange={(e) => handleSetStudentBelbin(inspectedStudent.id, e.target.value)}
              >
                <option value="">-- 미지정 --</option>
                {(['act', 'think', 'people'] as BelbinCat[]).map((cat) => (
                  <optgroup key={cat} label={BELBIN_LABEL[cat].name}>
                    {BELBIN_ROLES.filter((r) => r.cat === cat).map((r) => (
                      <option key={r.key} value={r.key}>
                        {r.name} ({BELBIN_LABEL[cat].name})
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
            <div>
              <div className="fw-700 text-sm">이 학생을 팀장으로 추천한 친구 ({voteMap[inspectedStudent.id]?.length || 0}표)</div>
              <div className="flex-wrap" style={{ marginTop: 6 }}>
                {(voteMap[inspectedStudent.id] || []).length === 0 ? (
                  <span className="muted text-sm">득표 없음</span>
                ) : (
                  voteMap[inspectedStudent.id].map((vid) => (
                    <span key={vid} className="badge badge-gold">{studentName(vid)}</span>
                  ))
                )}
              </div>
            </div>
            {inspectedResponse ? (
              <div className="stack-sm">
                <div>
                  <div className="fw-700 text-sm">투표한 팀장 후보</div>
                  <div className="flex-wrap" style={{ marginTop: 4 }}>
                    {inspectedResponse.leaderVotes.map((id) => (
                      <span key={id} className="badge badge-gold">{studentName(id)}</span>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="fw-700 text-sm">함께하고 싶은 친구</div>
                  <div className="flex-wrap" style={{ marginTop: 4 }}>
                    {inspectedResponse.wanted.map((id) => (
                      <span key={id} className="badge badge-blue">{studentName(id)}</span>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="fw-700 text-sm">피하고 싶은 친구 (교사 전용)</div>
                  <div className="flex-wrap" style={{ marginTop: 4 }}>
                    {inspectedResponse.avoided.map((id) => (
                      <span key={id} className="badge badge-crimson">{studentName(id)}</span>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="muted text-sm">아직 원스톱 설문을 제출하지 않았습니다.</div>
            )}
          </div>
        </div>
      )}

      {/* Student QR & Link Distribution Modal (Teacher Only) */}
      {!isStudentLocked && qrModalOpen && (
        <div className="modal-backdrop" onClick={() => setQrModalOpen(false)}>
          <div className="modal-panel stack-md" onClick={(e) => e.stopPropagation()}>
            <div className="flex-between">
              <div className="flex-wrap">
                <h3 className="section-title" style={{ margin: 0 }}>학생 설문 QR · 전용 링크 배포</h3>
                <span className="badge badge-gold">세션 {sessionId}</span>
              </div>
              <button className="btn btn-sm" onClick={() => setQrModalOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="retro-card-soft stack-sm" style={{ alignItems: 'center', textAlign: 'center' }}>
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="학생 전용 설문 QR 코드"
                  style={{
                    width: 220,
                    height: 220,
                    border: '2px solid var(--border-ink)',
                    borderRadius: 12,
                    background: '#FFFDF8',
                    padding: 6,
                  }}
                />
              ) : (
                <div className="text-sm muted">QR 코드를 생성하는 중...</div>
              )}
              <div className="text-sm fw-700">
                학생이 QR 또는 아래 링크로 접속하면 교사 대시보드·발표용 뷰가 자동 잠금됩니다.
              </div>
            </div>

            <div className="field">
              <label>학생 전용 접속 링크 (교사 화면 잠금)</label>
              <input
                type="text"
                readOnly
                className="input"
                value={studentShareUrl}
                onFocus={(e) => e.currentTarget.select()}
              />
            </div>

            <div className="flex-wrap">
              <button className="btn btn-blue" onClick={handleCopyStudentLink}>
                <ClipboardCopy className="w-4 h-4" /> 학생 링크 복사
              </button>
              <a
                className="btn btn-green"
                href={studentShareUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink className="w-4 h-4" /> 학생 화면 새 탭으로 열기
              </a>
              <button className="btn" onClick={handleRegenerateSession}>
                <RefreshCw className="w-4 h-4" /> 새 세션 발급
              </button>
            </div>

            <div className="text-xs muted">
              ※ 현재 로컬 모드에서는 같은 브라우저 내 새 탭 제출 시 교사 대시보드에 즉시 반영됩니다. 2단계(Firebase) 연동 시 학생 스마트폰에서도 실시간 집계됩니다.
            </div>
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
