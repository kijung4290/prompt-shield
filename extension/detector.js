// 개인정보 검출 규칙. 글자만 받아 위치를 돌려주며 아무것도 저장하거나 보내지 않는다.
// 규칙의 바탕은 PII 쉴드(kijung4290/pii-shield)의 pii_engine.py이다. 이미 가린 값(010-****-5678)은 찾지 않는다.
(() => {
  // hard: '그대로 보내기'를 허용하지 않는 종류
  const TYPES = {
    rrn: { label: '주민·외국인번호', tag: '주민번호', hard: true },
    card: { label: '카드번호', tag: '카드번호', hard: true },
    id: { label: '여권·운전면허번호', tag: '신분증번호', hard: true },
    secret: { label: '비밀키·토큰', tag: '비밀키', hard: true },
    custom: { label: '내가 정한 민감어', tag: '민감어' },
    email: { label: '이메일', tag: '이메일' },
    phone: { label: '전화번호', tag: '전화번호' },
    biz: { label: '사업자번호', tag: '사업자번호' },
    account: { label: '계좌번호', tag: '계좌번호' },
    address: { label: '주소', tag: '주소' },
    birth: { label: '생년월일', tag: '생년월일' },
    name: { label: '이름', tag: '이름' },
    sensitive: { label: '민감정보', tag: '민감정보' },
  };
  const ORDER = Object.keys(TYPES); // 겹치면 앞에 있는 종류가 이긴다

  // 전각 숫자·여러 가지 줄표를 보통 글자로 바꾼다. 한 글자씩 바꾸므로 위치가 밀리지 않는다.
  const plain = (text) => text
    .replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/[\u2010-\u2015\u2212\uFE63]/g, '-')
    .replace(/[\u00A0\u2000-\u200A\u3000]/g, ' ');

  // 웹이나 PDF에서 복사할 때 끼어드는, 눈에 보이지 않는 글자
  const HIDDEN = /[\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/, ALL_HIDDEN = new RegExp(HIDDEN, 'g');
  const clean = (text) => plain(text.replace(ALL_HIDDEN, ''));
  /** 보이지 않는 글자를 뺀 글과, 그 글의 위치를 원래 위치로 되돌리는 함수 */
  function visible(source) {
    if (!HIDDEN.test(source)) return { text: plain(source), at: (i) => i };
    let text = ''; const map = [];
    for (let i = 0; i < source.length; i++) if (!HIDDEN.test(source[i])) { map.push(i); text += source[i]; }
    return { text: plain(text), at: (i) => map[i] };
  }
  const MASKED = new RegExp(`^\\[(?:${Object.values(TYPES).map((t) => t.tag).join('|')})\\d+\\]`); // 이미 가린 표시

  const digits = (s) => s.replace(/\D/g, '');
  function luhn(number) {
    let sum = 0;
    [...number].reverse().forEach((c, i) => { let n = +c; if (i % 2) { n *= 2; if (n > 9) n -= 9; } sum += n; });
    return sum % 10 === 0;
  }

  const DATE6 = String.raw`\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])`;
  const MONTH_DAY = String.raw`[ \t]*[.\-/년][ \t]*(?:1[0-2]|0?[1-9])[ \t]*[.\-/월][ \t]*(?:3[01]|[12]\d|0?[1-9])[ \t]*일?`;
  const BANKS = '국민|KB|신한|우리|하나|KEB|농협|NH|기업|IBK|카카오뱅크|카카오|토스뱅크|토스|케이뱅크|우체국|새마을금고|새마을|수협|신협|SC제일|제일|씨티|대구|iM뱅크|부산|경남|광주|전북|제주|산업|KDB|저축은행|계좌번호|계좌|통장번호|통장';
  const PROVINCES = '서울특별시|서울시|서울|부산광역시|부산시|부산|대구광역시|대구시|대구|인천광역시|인천시|인천|광주광역시|광주시|광주|대전광역시|대전시|대전|울산광역시|울산시|울산|세종특별자치시|세종시|경기도|경기|강원특별자치도|강원도|강원|충청북도|충북|충청남도|충남|전북특별자치도|전라북도|전북|전라남도|전남|경상북도|경북|경상남도|경남|제주특별자치도|제주도';

  // [종류, 정규식(찾은 값은 v 묶음, 없으면 전체), 추가 확인]
  const RULES = [
    ['rrn', new RegExp(String.raw`(?<![\d-])${DATE6}\s?-?\s?[1-8]\d{6}(?![\d-])`, 'g')],
    // 띄어 쓴 네 묶음은 보통 숫자일 수도 있어 카드번호 검증을 거친다
    ['card', /(?<![\d-])(?:2[2-7]|[3-69]\d)\d{2}[- ]\d{4}[- ]\d{4}[- ]\d{4}(?![\d-])/g, (v) => !v.includes(' ') || luhn(digits(v))],
    ['card', /(?<![\d-])3[47]\d{2}[- ]\d{6}[- ]\d{5}(?![\d-])/g, (v) => luhn(digits(v))],
    ['card', /(?<!\d)(?:(?:2[2-7]|[3-69]\d)\d{14}|3[47]\d{13})(?!\d)/g, luhn],
    ['id', /여권\s?(?:번호)?\s*(?:는|은)?\s*:?\s*(?<v>[MSRGD]\d{8}|[MSRGD]\d{3}[A-Z]\d{4})(?![A-Z0-9])/gi],
    ['id', /(?<![\d-])(?:1[1-9]|2[0-8]|서울|부산|대구|인천|광주|대전|울산|경기|강원|충북|충남|전북|전남|경북|경남|제주)-\d{2}-\d{6}-\d{2}(?![\d-])/g],
    ['secret', /(?<![\w-])(?:sk-[\w-]{16,}|AIza[\w-]{20,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|AKIA[0-9A-Z]{16}|xox[abp]-[\w-]{10,}|Bearer\s+[\w.-]{20,})/g],
    ['secret', /(?:비밀번호|비번|패스워드)\s*(?:는|은)?\s*[:=]\s*(?<v>[!-+\--~]{4,40})/g],
    // 콜론이 없거나 영어면 설명글·코드와 헷갈리므로 숫자가 섞인 값만 본다
    ['secret', /(?:비밀번호|비번|패스워드)(?:는|은|가|이)?\s+(?!(?:sha|md5|aes|rsa|base64|pbkdf2|argon2|utf|http))(?<v>(?=[!-~]*\d)(?=[!-~]*[a-z])[!-+\--~]{4,40})/gi],
    ['secret', /(?:password|passwd)["']?\s*[:=]\s*["']?(?<v>(?=[!-~]*\d)[^\s"',;]{4,40})/gi],
    ['email', /(?<![\w.%+-])[\w.%+-]{1,64}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,12}(?![A-Za-z0-9])/g],
    ['phone', /(?<![\d-])(?:\+?82[-. ]?\(?0?\)?1[016789]|01[016789])[-. ]{0,3}\d{3,4}[-. ]{0,3}\d{4}(?![\d-])/g],
    ['phone', /(?<![\d-])\(?0(?:2|[3-6][1-5]|70|50\d)\)?[-. ]{0,3}\d{3,4}[-. ]{0,3}\d{4}(?![\d-])/g],
    ['biz', /(?:사업자(?:등록)?번호|등록번호)\s*:?\s*(?<v>\d{3}-\d{2}-\d{5})(?!\d)/g],
    ['account', new RegExp(String.raw`(?:${BANKS})\s*(?:은행)?\s*[:(\s]{0,4}(?<v>\d{2,6}-\d{2,6}(?:-\d{1,7}){1,2}|\d{10,14})(?![\d-])`, 'g'), (v) => digits(v).length >= 10],
    ['account', /(?<![\d-])\d{3,6}-\d{2,6}-\d{2,7}(?:-\d{1,3})?(?![\d-])/g, (v) => digits(v).length >= 10 && digits(v).length <= 15],
    ['birth', new RegExp(String.raw`(?:생년월일|출생일|생일)[ \t]*(?:은|는|이)?[ \t]*:?[ \t]*(?<v>(?:(?:19|20)\d{2}|\d{2})${MONTH_DAY}|(?:19|20)?${DATE6}(?!\d))`, 'g')],
    ['birth', new RegExp(String.raw`(?<!\d)(?:(?:19|20)\d{2}|\d{2})${MONTH_DAY}[.]?[ \t]*(?:생(?![가-힣])|출생)`, 'g')],
    ['address', new RegExp(String.raw`(?<![가-힣])(?:${PROVINCES})\s+(?:[가-힣]{1,6}(?:시|군|구)\s+){0,2}(?:[가-힣]{1,6}(?:읍|면)\s+)?[가-힣\d]{1,12}(?:로|길|동|리|가)(?:\s?\d+번?길)?\s?\d{1,5}(?:-\d{1,5})?(?:번지)?(?:[\s,]+[가-힣A-Za-z\d]{1,12}(?:아파트|빌라|주택|맨션|타운|오피스텔|빌딩|타워|단지|마을|주공))?(?:[\s,]+\d{1,4}동)?(?:[\s,]*\d{1,4}호)?(?:[\s,]*\d{1,2}층)?`, 'g')],
    ['address', /(?<![가-힣])[가-힣]{1,6}(?:시|군|구|읍|면)\s+[가-힣\d]{1,12}(?:로|길)(?:\s?\d+번?길)?\s?\d{1,5}(?:-\d{1,5})?(?![\d가-힣])(?:[\s,]+[가-힣A-Za-z\d]{1,12}(?:아파트|빌라|주택|맨션|타운|오피스텔|빌딩|타워|단지|마을|주공))?(?:[\s,]+\d{1,4}동)?(?:[\s,]*\d{1,4}호)?/g],
    ['address', /(?<![가-힣\d])[가-힣]{1,6}\d{0,2}(?:동|리)\s?\d{1,4}-\d{1,4}(?:번지)?(?![\d-])|(?<!\d)\d{1,5}(?:-\d{1,5})?\s?번지(?![가-힣]*수)/g],
    ['address', /(?:[가-힣A-Za-z\d]{1,12}(?:아파트|빌라|맨션|타운|오피스텔|주공)\s*)?(?<!\d)\d{1,4}\s?동\s?\d{1,4}\s?호(?=$|[^가-힣]|[에로는은가의])/g],
  ];

  // ── 이름 ──
  const SURNAMES = new Set('김이박최정강조윤장임한오서신권황안송류전홍고문양손배백허유남심노하곽성차주우구민진지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용');
  const DOUBLE_SURNAMES = new Set(['남궁', '황보', '제갈', '선우', '사공', '독고', '서문', '동방']);
  // 이름 모양이지만 이름이 아닌 말
  const NOT_NAMES = new Set((
    '담당자 신청인 신청자 대상자 이용자 보호자 상담자 상담원 주무관 팀장 관장 부장 과장 대리 주임 선생 사장 원장 이사 회장 실장 소장 국장 '
    + '당사자 가구원 세대주 배우자 수급자 차상위 예금주 연락처 원주시 서울시 부산시 대구시 인천시 광주시 대전시 울산시 세종시 경기도 강원도 '
    + '미지급 부적격 확인서 동의서 신청서 추천서 영수증 진행중 고객 손님 주인 어머 아버 부모 이모 고모 장모 장인 조카 형수 신부 신랑 강사 기사 교수 '
    + '임원 위원 의원 의사 변호사 전문가 전문의 하나 공주 왕자 유저 구매자 판매자 이웃 여러 선배 후배 도련 주민 국민 시민 회원 구독자 지원자 이민자 '
    + '성인 노인 여성 남성 여자 남자 장애 장애인 유아 소아 신규 기존 전체 모든 우리 이런 저런 그런 해당 주요 이번 지난 고령 고위험 방문 지원 신청 우수 신입 '
    + '전문 일반 현재 이전 추가 한부모 조손 연구자 소수자 지도자 소비자 유권자 구직자 노동자 주도자 연출자 이주민 원주민 주최자 유의어 노하우 공문서 구성원 이야기 주소창 하지만 지우개 고지서 손대지 유효성 이중선 고도화 정해진 '
    + '안정성 유연성 우수성 공정성 진정성 주도성 유용성 정확성 전문성 고유성 여성 남성 이동성 신뢰성 '
    + '어르신 도우미 사용자 관리자 작성자 진행자 참여자 참석자 기획자 개발자 제작자 운영자 유지 조정 소유자 정규식 한국인 외국인 조력자 이해 기준 조건 '
    + '이미지 유의미 무의미 전용 임시 성명 이름 명단 서명 정보 주소 전화 문의 안내 공지 유료 무료').split(/\s+/));
  const BAD_TAIL = /(?:복지|센터|기관|상담|관리|현황|내역|금액|지급|신청|접수|선정|평가|동의|안내|조회|기록|보고|계획|일지|명단|주소|번호|계좌|은행|카드|수급|대상|가정|가구|세대|중증|경증|위기|저소득|시설|병원|학교|기업|회사)$/;
  const BAD_TWO = /[시군구동읍면리로길관원실팀부과국청소처회단사장금비서표지일월년명건호층점역적인각든런한할된될은는을를의에]$/;

  // 뒤에 조사가 붙으면 이름처럼 보이는 두 글자 낱말('지원+이', '변경+은')
  const NOUNS = new Set((
    '강의 강제 강조 강화 강원 건강 경기 경우 고려 고민 고유 고정 고객 공고 공개 공부 공식 공용 공유 공문 공지 공정 구매 구분 구성 구조 구체 국민 권한 권리 근거 금융 '
    + '기관 기기 기록 기본 기존 기준 기획 길이 나이 남기 남은 노인 노래 도구 도로 도움 도시 마지 맹목 명령 명시 명의 모두 모든 모임 목록 문구 문단 문서 문의 문자 문장 문제 문항 민간 민원 '
    + '반대 반드 반복 반영 방문 방법 방식 방향 방해 배경 배송 배우 배정 배치 배포 백업 변경 변수 변환 변화 봉사 '
    + '사용 상대 서로 서명 서류 서버 서비 서울 석사 선정 선택 설명 설정 설치 성공 성과 성별 성인 성장 소개 소득 소리 소비 소수 소식 손글 손수 송금 송신 수정 신경 신고 신규 신뢰 신문 신용 신중 신청 신호 심리 심사 심의 심하 '
    + '안건 안내 안전 안정 양식 양쪽 어린 어르 엄마 엄격 여기 여러 여성 여유 연결 연구 연도 연동 연락 연령 연말 연습 연장 염려 예산 오늘 오래 오류 오른 오전 오후 옥상 왕복 용도 용량 우리 우선 우수 우체 원고 원금 원래 원문 원본 원서 원인 원주 위치 위험 유료 유명 유사 유의 유일 유지 유형 육아 은행 음성 의견 의미 '
    + '이것 이곳 이내 이동 이런 이력 이름 이미 이번 이상 이수 이야 이용 이유 이외 이일 이자 이전 이제 이하 이해 이후 인근 인물 인쇄 인원 인정 인증 임금 임대 임시 임신 임원 임의 '
    + '장소 장애 장점 전국 전문 전부 전송 전원 전자 전진 전체 전혀 전화 정규 정기 정도 정리 정말 정보 정부 정상 정서 정식 정원 정의 정책 정해 정확 제공 제목 제안 제외 제일 제출 제한 조건 조금 조사 조언 조용 조절 조정 조직 조회 주거 주기 주말 주민 주변 주석 주세 주소 주시 주식 주의 주일 주제 주차 중요 지금 지도 지능 지방 지연 지역 지우 지원 지정 지출 지하 진단 진로 진실 진심 진정 진행 '
    + '차례 차상 차이 차지 채용 채우 채워 천천 최고 최근 최대 최상 최선 최소 최신 최우 최종 최초 추가 추천 탁자 표시 표준 하나 하는 하단 하루 하지 하위 한국 한글 한도 한번 한정 함수 허가 허용 현금 현재 현황 형식 형태 홍보 황금').split(' '));
  const LIKE_JOSA = /[은이만인기하한원지고나용형도로와과의자별함해할된며면서에철창수화]$/;
  const TITLED = /^.(?:주임|과장|팀장|부장|대리|선생|원장|관장|사장|교수|박사|실장|국장|소장|회장|이사|대표|기사|주사|변호)$/;

  function likelyName(word) {
    if (NOT_NAMES.has(word) || BAD_TAIL.test(word) || TITLED.test(word)) return false;
    if (word.length === 3 && NOUNS.has(word.slice(0, 2)) && LIKE_JOSA.test(word)) return false;
    if (word.length === 4) return DOUBLE_SURNAMES.has(word.slice(0, 2));
    if (!SURNAMES.has(word[0])) return false;
    return word.length === 3 || (!BAD_TWO.test(word) && !NOUNS.has(word));
  }

  const JOSA = '(?:은|는|이|가|을|를|의|과|와|도|만|이가|이는|이랑|랑|하고|에게|한테|께서|께|에|로|으로|이며|이고|입니다|이다|까지|부터)?(?![가-힣])';
  const AFTER_NAME = new RegExp(`^(?:${JOSA}$|씨|님)`), AFTER_GIVEN = /^(?:씨|님|이가|이는|이를|이의|이에게|이랑|이와|이도|은|는|가|를|에게|한테|와|랑|야)$/;
  const NAME_RULES = [
    /(?:성명|이름|대상자명?|이용자명?|내담자명?|신청인|신청자|수급자|보호자명?|의뢰인|예금주|수령인|담당자|상담자|작성자|추천인|세대주|배우자|대표자|고객명|회원명|환자명?|학생명)\s*[:=]\s*([가-힣]{2,4})(?![가-힣])/g,
    // 서식의 '성 명' 뒤, 다음 칸이나 다음 줄에 적은 이름
    /(?<![가-힣])(?:성\s{0,4}명|이용자명|대상자명|내담자명|환자명|신청인|보호자|예금주|대표자|세대주)[ \t]*[:\n\t][ \t\n]*([가-힣]{2,4})(?![가-힣])/g,
    /(?:이름은|성함은)\s*([가-힣]{2,4}?)(?=이고|이며|입니다|이에요|예요|이야|야|[^가-힣]|$)/g,
    new RegExp(String.raw`(?<![가-힣])([가-힣]{2,4}) ?(?:씨|님|어르신|할머니|할아버지)${JOSA}`, 'g'),
    /(?<![가-힣])([가-힣]{2,4})\s*[(/]\s*(?:남|여|남성|여성|만?\s*\d{1,3}\s*세|\d{2,4}년생)(?![가-힣])/g,
  ];
  // 이름에 흔한 글자
  const COMMON = '김이박최정강조윤장임한오서신권황안송류유전홍고문양손배백허남심노하곽성차주우구민진지엄채원천방공현함변염';
  const MIDDLE = '길덕만을점판필가건경광규근금기길나다대도동두말명문미민병보복봉상서석선성세소수순승시아연영예옥용우원유윤은의인일재정종주준중지진찬창채천철춘태하한해현형혜호홍화효희';
  const LAST = '화후건경광구권규균근기나남년덕란랑래례린만모미민배범별복봄분빈산삼서석선섭성수숙순식심아연열영예옥완용우욱웅원윤율은이인임자재정주준중지진찬창철태하학한헌혁현형혜호환훈희';
  // 성명 칸이 분명하면 성이 드물거나 외국 이름이어도 이름으로 본다
  const CERTAIN = /(?<![가-힣])(?:성\s{0,4}명|이용자명|대상자명|내담자명|환자명|아동명|학생명)[ \t]*:[ \t]*([가-힣]{2,4}(?![가-힣])|[A-Z][A-Za-z'-]+(?: [A-Z][A-Za-z'.-]*){1,4}|[가-힣] {1,3}[가-힣] {1,3}[가-힣](?! {0,3}[가-힣]))/g;
  const NOT_VALUE = /^(?:없음|미정|본인|동일|자필|필수|선택|기타|비고|합계|소계|총계|계|성별|나이|연령|생년월일|주소|연락처|전화|전화번호|관계|직업|서명|날짜|일자|기재|작성|입력|확인|해당|상동|위와|같음|익명|가명|비공개|무기명|구분|번호|순번|연번|소속|부서|직위|직급|담당|내용|이름|성명|참고|예시|홍보|안내)/;
  const certainName = (word) => { const w = word.replace(/ /g, ''); return /^[A-Z]/.test(word) || !(NOT_VALUE.test(w) || NOT_NAMES.has(w) || NOUNS.has(w) || BAD_TAIL.test(w)); };

  // ── 표: '성명', '연락처' 같은 머리글이 있으면 그 아래 칸을 본다(엑셀 붙여넣기·CSV·XLSX)
  const HEADS = [
    ['name', /^(?:성\s*명|(?:이용자|대상자|내담자|신청자|신청인|보호자|수급자|환자|아동|학생|회원|참여자|봉사자|후원자|예금주|세대주|수령인)\s*(?:성명|이름|명)?)$/],
    ['familiar', /^이\s*름$/], // 설명표의 '이름' 열에는 이름 아닌 말도 많아, 이름처럼 생긴 것만 본다
    ['phone', /^(?:(?:휴대|보호자|비상|자택)?\s*(?:전화|연락처|핸드폰|휴대폰)(?:\s*번호)?|H\.?P)$/i],
    ['address', /^(?:(?:현|자택|상세|거주지|도로명)?\s*주\s*소|거주지|주소지)$/],
    ['birth', /^(?:생\s*년\s*월\s*일|출생일|생일)$/],
  ];
  const split = (line, by) => { // 칸의 시작 위치와 내용. CSV의 따옴표 안 쉼표는 나누지 않는다
    const out = []; let start = 0, quoted = false;
    for (let i = 0; i <= line.length; i++) { if (line[i] === '"') quoted = !quoted; if (i === line.length || (line[i] === by && !(quoted && by === ','))) { const raw = line.slice(start, i), lead = raw.match(/^[\s"*]*/)[0].length; out.push([start + lead, raw.slice(lead).replace(/[\s"*]+$/, '')]); start = i + 1; } }
    return out;
  };
  function readTables(text, add) {
    let heads = null, by = '', at = 0, gap = false;
    const lines = text.split('\n'), odd = (s) => (s.match(/"/g)?.length ?? 0) % 2 === 1;
    for (let n = 0; n < lines.length; n++) {
      let line = lines[n];
      if (heads && by === ',' && odd(line)) for (let k = 0; k < 20 && n + 1 < lines.length && odd(line); k++) line += '\n' + lines[++n]; // 따옴표 안에서 줄을 바꾼 CSV 칸
      const base = at; at += line.length + 1;
      if (!line.trim()) { gap = true; continue; } // 표 가운데의 빈 줄
      if (line.length > 5000) { heads = null; continue; }
      const mark = ['\t', '|', ','].find((m) => line.includes(m));
      if (!mark) { heads = null; continue; }
      const cells = split(line, mark), found = cells.map(([, v]) => HEADS.find(([, re]) => re.test(v))?.[0]);
      // 짧은 칸으로만 된 줄이고 머리글이 있으면 새 표의 시작이다
      if (found.some(Boolean) && cells.every(([, v]) => v.length < 20)) { heads = found; by = mark; gap = false; continue; }
      if (!heads || mark !== by || (gap && (cells.length !== heads.length || (by === ',' && cells.length < 3)))) { heads = null; continue; } // 빈 줄 뒤에는 칸 수까지 같아야 이어진 표로 본다
      cells.forEach(([from, value], i) => {
        const type = heads[i], start = base + from; if (!type || !value) return;
        if (type === 'name') { const name = value.match(/^(?:[가-힣]{2,5}(?![가-힣])|[A-Z][A-Za-z'-]+(?: [A-Z][A-Za-z'.-]*){1,4})/)?.[0]; if (name && certainName(name)) add('name', start, name); }
        if (type === 'familiar') { const name = value.match(/^[가-힣]{2,4}(?![가-힣])/)?.[0]; if (name && likelyName(name) && new RegExp(`^${BARE_RULE.source}`).test(name)) add('name', start, name); }
        if (type === 'phone' && /^\d[\d -]{7,13}$/.test(value) && digits(value).length >= 9 && digits(value).length <= 11) add('phone', start, value); // 엑셀은 맨 앞 0을 지운다
        if (type === 'address' && value.length >= 5 && /[가-힣].*(?:\d|시|군|구|읍|면|동|리)/.test(value)) add('address', start, value);
        if (type === 'birth' && /^(?:(?:19|20)?\d{6}|\d{2,4}[.\-/년 ]+\d{1,2}[.\-/월 ]+\d{1,2}[.일]?)$/.test(value)) add('birth', start, value);
      });
    }
  }

  // 직함·역할 앞에서는 세 글자 이름만 본다('신규 이용자'처럼 두 글자 꾸밈말이 많다)
  const ROLE_RULE = new RegExp(String.raw`(?<![가-힣])([${COMMON}](?:[가-힣](?![은는을를의에한할된될하인용별만과와나던운진])[가-힣]|[${MIDDLE}][${LAST}])) ?(?:아동|학생|보호자|대상자|이용자|내담자|환자|회원|대표|원장|관장|팀장|과장|부장|대리|주임|선생님?|사회복지사|주무관|간호사)${JOSA}`, 'g');
  const SUBJECT_RULE = new RegExp(String.raw`(?:대상자|이용자|내담자|신청인|보호자|의뢰인|고객|환자|어르신)인? ([${COMMON}](?:[가-힣](?![은는을를의에한할된될하인용별만과와나던운진])[가-힣]|[${MIDDLE}][${LAST}]))${JOSA}`, 'g');
  // 앞뒤 단서가 없는 이름: 흔한 성 + 이름에 흔한 글자 두 개일 때만
  const BARE_RULE = new RegExp(String.raw`(?<![가-힣A-Za-z])([${COMMON}](?:하늘|아름|보람|슬기|한솔|한별|다솜|길동|분이)|(?:[김박최윤황류곽홍송허백민엄][${MIDDLE}][${LAST}])|(?:[${COMMON}][${MIDDLE}](?:(?![은이만인기하한원])[${LAST}]|[은이만인기하한원](?! ?[가-힣])|[은이만인기하한원](?=(?:은|는|이|가|을|를|의|과|와|도|에게|께서) ))))${JOSA}`, 'g');

  // ── 민감정보(개인정보 보호법 제23조와 복지 현장에서 조심하는 내용). 누구인지 알 수 있는 정보와 함께 있을 때만 알린다.
  const SENSITIVE = /치매|알츠하이머|파킨슨|조현병|우울증|조울증|양극성\s?장애|공황장애|불안장애|자폐|(?:지적|발달|정신|지체|시각|청각|뇌병변|신장)\s?장애|뇌전증|항암|암\s?진단|당뇨|에이즈|HIV|결핵|간염|(?:알코올|도박|약물)\s?(?:중독|의존)|정신과|진단명|장애\s?(?:등급|정도)|자해|자살|성폭력|성폭행|가정폭력|(?:아동|노인|장애인)?\s?학대|전과(?=[가-힣]?(?:\s|$))|범죄경력|교도소|출소|보호관찰|노동조합|당원|성소수자|성적\s?지향|임신|낙태|유전\s?질환|기초생활\s?수급|차상위/g;

  /**
   * @param {string} source 검사할 글
   * @param {{off?: string[], custom?: string[], allow?: string[], sensitiveAlone?: boolean}} [options]
   * @returns {{start: number, end: number, value: string, type: string}[]} 앞에서부터 겹치지 않게 정렬한 목록
   */
  function detect(source, { off = [], custom = [], allow = [], sensitiveAlone = false } = {}) {
    const { text, at } = visible(source), found = [];
    const allowed = new Set(allow.map((t) => clean(t).trim()));
    const add = (type, start, value) => {
      if (value && !MASKED.test(value) && !off.includes(type) && (type === 'custom' || !allowed.has(value))) found.push({ start, end: start + value.length, type });
    };

    for (const word of custom) {
      const t = clean(word).trim();
      if (t.length < 2) continue;
      for (let i = text.indexOf(t); i !== -1; i = text.indexOf(t, i + t.length)) add('custom', i, t);
    }
    for (const [type, re, ok] of RULES) {
      for (const m of text.matchAll(re)) {
        const value = (m.groups?.v ?? m[0]).trimEnd();
        if (!ok || ok(value)) add(type, m.index + m[0].indexOf(value), value);
      }
    }
    readTables(text, add);
    if (!off.includes('name')) {
      const names = new Set(found.filter((s) => s.type === 'name').map((s) => text.slice(s.start, s.end)).filter((n) => /^[가-힣]{3,4}$/.test(n)));
      for (const m of text.matchAll(CERTAIN)) if (certainName(m[1])) { add('name', m.index + m[0].length - m[1].length, m[1]); if (/^[가-힣]{3,4}$/.test(m[1])) names.add(m[1]); }
      for (const re of [...NAME_RULES, ROLE_RULE, SUBJECT_RULE, BARE_RULE]) {
        for (const m of text.matchAll(re)) if (likelyName(m[1])) names.add(m[1]);
      }
      // 한 번 이름으로 본 말은 글 안의 다른 자리에서도 찾는다
      // '김민수'가 나온 글의 '민수가', '민수 씨'도 같은 사람이다
      const givens = new Set([...names].filter((n) => n.length === 3).map((n) => n.slice(1)).filter((g) => !NOUNS.has(g) && !NOT_NAMES.has(g)));
      if (names.size) for (const { 0: run, index } of text.matchAll(/[가-힣]{2,}/g)) { // 명단이 길어도 글은 한 번만 훑는다
        for (const length of [4, 3, 2]) { const word = run.slice(0, length); if (names.has(word) && word.length === length && AFTER_NAME.test(run.slice(length))) { add('name', index, word); break; } }
        const given = run.slice(0, 2), rest = run.slice(2);
        if (givens.has(given) && (rest ? AFTER_GIVEN.test(rest) : /^ (?:씨|님)(?![가-힣])/.test(text.slice(index + 2, index + 5)))) add('name', index, given);
      }
    }

    found.sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type) || (b.end - b.start) - (a.end - a.start) || a.start - b.start);
    const kept = [], taken = new Uint8Array(text.length);
    for (const s of found) if (!taken.subarray(s.start, s.end).includes(1)) { taken.fill(1, s.start, s.end); kept.push(s); }
    if (kept.length || sensitiveAlone) {
      const words = [];
      for (const m of text.matchAll(SENSITIVE)) {
        if (off.includes('sensitive') || allowed.has(m[0])) continue;
        const s = { start: m.index, end: m.index + m[0].length, type: 'sensitive' };
        if (!taken.subarray(s.start, s.end).includes(1)) words.push(s);
      }
      for (const w of words) kept.push(w);
    }
    return kept.sort((a, b) => a.start - b.start).map(({ start, end, type }) => {
      const from = at(start), to = at(end - 1) + 1;
      return { start: from, end: to, type, value: source.slice(from, to) };
    });
  }

  /** 같은 값은 같은 표시([이름1])로 바꾼다. book은 대화하는 동안 번호를 이어 가기 위한 표이다. 민감정보는 바꾸지 않는다. */
  function tagFor({ type, value }, book) {
    const word = clean(value);
    if (type === 'name' && word.length === 2) { const full = [...book.keys()].find((k) => /^name:...$/.test(k) && k.endsWith(word)); if (full) return book.get(full); }
    const key = `${type}:${word}`;
    if (!book.has(key)) book.set(key, `[${TYPES[type].tag}${[...book.keys()].filter((k) => k.startsWith(type + ':')).length + 1}]`);
    return book.get(key);
  }

  globalThis.PromptShieldDetector = { TYPES, detect, tagFor, clean };
})();
