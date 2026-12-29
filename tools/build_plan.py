"""Builds data/plan.json (the training plan the site renders and checks against).

Usage:  python build_plan.py <site-data-dir>
Edit the tables below, then re-run. Dates are the Monday of each week.
"""
import datetime as dt
import json
import sys

out_dir = sys.argv[1].rstrip("/\\")
D = dt.date
ORD = ["첫째", "둘째", "셋째", "넷째", "다섯째"]


def week_label(monday):
    thu = monday + dt.timedelta(days=3)          # a week belongs to the month of its Thursday
    return "%d월 %s 주" % (thu.month, ORD[(thu.day - 1) // 7])


HYROX = {0: ("Functional", "RPE 8–9"), 1: ("Double", "RPE 8 · 한두 개 여유"),
         3: ("Interval / Strength", "RPE 8–9"), 4: ("Single", "전력")}
HOLIDAYS = {D(2026, 12, 25): "성탄절", D(2027, 1, 1): "신정"}   # days HY5 is closed or has no class
MAINTENANCE = (D(2026, 12, 24), D(2027, 1, 1))   # year-end week: no deficit

# monday: (gym round-trip run weekdays, bonus gym round-trip run weekdays, Wednesday run, Wednesday detail, recovery week?)
# Wednesday runs are written the way the user plans them: pace + distance, run straight through ("4:35 5km 지속주").
# Paces come from the 12/2 5 km test (21:29 · 4:09 4:26 4:27 4:20 4:06); re-set them after the 1/27 re-test.
# Breaks only where the pace is faster than can be held for the whole distance (1 km / 300 m reps); those carry the
# user's interval notation and the distance of the fast part. Every detail ends with the day's total distance.
STRIDES = "200m 빠르게 4번"
STRIDE_HOW = "200m는 44–46초 · 전력 아님 · 사이는 걸어서 회복"
WEEKS = {
    D(2026, 11, 23): ([3], [], "조깅 8km + " + STRIDES, "심박 150 이하 · " + STRIDE_HOW + " · 총 10km", False),
    D(2026, 11, 30): ([3], [], "5km 기록 측정", "트랙 12.5바퀴 · 앞뒤 조깅 2km씩 · 총 9km · 이 기록으로 모든 페이스를 다시 맞춰요 · 발바닥이나 종아리가 아프면 측정은 다음 주로", False),
    D(2026, 12, 7): ([0, 3], [], "4:25 6km 지속주", "10km 기록보다 빠르게 · 400m 1:46 · 앞뒤 조깅 2km씩 · 총 10km", False),
    D(2026, 12, 14): ([0, 3], [1], "4:05 1000/400 × 6", "1km 4:05 (400m 1:38) · 회복은 400m 조깅 · 앞뒤 조깅 1.5km씩 · 총 11km", False),
    D(2026, 12, 21): ([], [], "조깅 5km + " + STRIDES, "회복 주 · 가볍게 · 총 7km", True),
    D(2026, 12, 28): ([0, 3], [1], "4:20 7km 지속주", "400m 1:44 · 앞뒤 조깅 2.5km씩 · 총 12km · 끝까지 같은 페이스", False),
    D(2027, 1, 4): ([], [], "크루 15km 지속주", "4K + 4K + 4K + 3K · 그룹 4 · 5:00 / 5:00 / 4:50 / 4:50–4:40 · 감기 뒤 첫 지속주 · 웜업·쿨다운 포함 약 18km", False),
    D(2027, 1, 11): ([], [], "크루 15km 지속주", "4K + 4K + 4K + 3K · 그룹 3.5 · 4:40 / 4:40 / 4:40 / 4:40–4:30 · 1/5보다 한 그룹 위 · 웜업·쿨다운 포함 약 18km", False),
    D(2027, 1, 18): ([], [], "크루 1000/200 × 8–10", "그룹 3 · 1km 4:00 · 200m 조깅 · 12/17 1km 4:07–4:14보다 빠르게 · 웜업·쿨다운 포함 약 14km", False),
    D(2027, 1, 25): ([], [], "크루 1000/200 × 8", "회복 주라 8회만 · 그룹 3 · 1km 4:00 · 200m 조깅 · 5km 재측정은 2월로 · 웜업·쿨다운 포함 약 13km", True),
}
# Weekend easy run (Saturday, or Sunday instead), added 2026-11-27; none in recovery weeks. No distance until the user sets
# one (the user, 2026-12-01), so it stays out of the weekly total.
WEEKEND = {D(2026, 11, 30), D(2026, 12, 7), D(2026, 12, 14), D(2026, 12, 28), D(2027, 1, 4), D(2027, 1, 11), D(2027, 1, 18)}
WED_KM = {D(2026, 11, 23): 10, D(2026, 11, 30): 9, D(2026, 12, 7): 10, D(2026, 12, 14): 11, D(2026, 12, 21): 0,
          D(2026, 12, 28): 0, D(2027, 1, 4): 18, D(2027, 1, 11): 18, D(2027, 1, 18): 14, D(2027, 1, 25): 13}

# From 12/28 the user trains at HyRun Hybrid Gym (the user, 2026-12-23): a one-month pass, reached by bus (35–40 min one
# way, too many lights to run or bike), so no round-trip runs or rides. Tue and Thu: 18:30 WOD + 20:30 bootcamp; Saturday
# 09:00 class; Wednesday full rest; the quality run moves from Wednesday to Monday (the "Wednesday" tables above are the
# quality day of the week); Friday easy jog; Sunday long run, 10 km first, +2 km every two weeks.
# HyRun is closed on the last Saturday of each month and on public holidays.
HYRUN_FROM = D(2026, 12, 28)
UPPER_FROM = D(2027, 1, 13)   # Wednesday-night upper body, for physique (the user, 2026-12-29); not in recovery weeks
LONG_KM = {D(2026, 12, 28): 15, D(2027, 1, 4): 12, D(2027, 1, 11): 12, D(2027, 1, 18): 14, D(2027, 1, 25): 8}
HYRUN_CLOSED = {D(2027, 1, 30): "하이런 휴관 · 매달 마지막 토요일"}
# Weeks whose run line is written by hand because DAY_SET moved the quality run.
RUN_NOTE = {D(2026, 12, 28): "금요일 롱런 15km · 감기로 지속주는 쉼"}

# Running paces, oldest first. Add a row whenever they are re-set (5 km test, a race, a clear change in feel).
# First row from the 12/2 5 km test (21:29, ~VDOT 46; strong last km, so a little was left). Set one notch faster than
# the plain table, and the Wednesdays progress from there: the user expects form to come back fast (10 km 38:15 in 2024)
# and found the first version conservative (2026-12-02). Then (same evening): the user trains at "can I even do this?"
# and ran 10 km 38:15 that way, so the Wednesdays are stretch sessions now. Volume ramp is unchanged; only the
# Wednesdays got harder. Missed pace -> 5 s slower next time.
# The starting estimates that were shown before, for reference:
#   {"date": "2026-11-25", "basis": "시작 추정값 · 11월 러닝 기록 기준",
#    "easy": "5:50–6:15", "tempo": "4:40", "threshold": "4:35", "rep1k": "4:10", "rep300": "72–75초"},
PACES = [
    {"date": "2026-12-02", "basis": "5km 기록 측정 21:29 · 마지막 1km 4:06", "easy": "6:00–6:30", "tempo": "4:35", "threshold": "4:25",
     "rep1k": "4:05", "rep400": "3:55"},
]

# What each week is for, in one line (shown beside the week's name).
CONCEPT = {
    D(2026, 11, 23): "고강도 Hyrox Training 적응 · 러닝 마일리지 다시 쌓기 시작 · 체육관 왕복 러닝 첫 시도",
    D(2026, 11, 30): "월·화 러닝 쉬고 발바닥·종아리 회복 · 수요일 5km 기록 측정에 집중 · 주말 조깅 시작",
    D(2026, 12, 7): "4:25 6km 지속주로 시작 · 프로 무게에 익숙해지기 · 왕복 러닝 주 2회",
    D(2026, 12, 14): "1km 인터벌 6번 · 화요일 왕복 러닝 보너스 시작",
    D(2026, 12, 21): "회복 주 · Single은 화요일로 · 수·목·금 감기로 쉬기 · 일요일 서울 모브에서 Hyrox",
    D(2026, 12, 28): "하이런 첫 주 · 감기 뒤 다시 시작 · 화요일 와드 · 금요일 롱런 15km · 토요일 주말반",
    D(2027, 1, 4): "화요일 러닝크루 합류 · 15km 지속주 그룹 4 · 월·목 부트캠프",
    D(2027, 1, 11): "15km 지속주 한 그룹 위로 (그룹 3.5) · 수요일 밤 상체 웨이트 시작",
    D(2027, 1, 18): "크루 1km 인터벌 그룹 3 (4:00) · 롱런 14km로",
    D(2027, 1, 25): "회복 주 · 크루 인터벌 8회만 · 부트캠프는 RPE 7 · 토요일 휴관",
}

COMMUTE_OUT, COMMUTE_BACK = 4, 4.3               # home -> gym and gym -> home by the running routes (measured 2026-11-26)
COMMUTE_KM = COMMUTE_OUT + COMMUTE_BACK
km = lambda x: "%g" % round(x, 1)
FIRST_DAY = D(2026, 11, 23)                      # the first Hyrox Training: week 1 starts here
NO_CORE = {D(2026, 11, 23), D(2026, 11, 24)}     # days the hanging leg raises were not part of the session
# Days off running with Hyrox Training kept (the user, 2026-11-30: early plantar fasciitis signs and a left calf close to
# cramping after the mileage jump of 11/25-11/29; rest Mon-Tue and save the legs for Wednesday's 5 km test).
# Targets set after the fact to match what the day turned out to be (the user, 2026-11-30: that weekend was for running,
# not rest): a long run day eats like a run-commute day, an easy jog like a Hyrox day.
KCAL_SET = {D(2026, 11, 28): (2500, 320), D(2026, 11, 29): (2300, 270), D(2026, 12, 11): (2300, 270)}
RUN_REST = {D(2026, 11, 30): "발바닥 족저근막 전조 · 왼쪽 종아리 회복 · 체육관은 자전거로",
            D(2026, 12, 1): "발바닥·종아리 회복 · 수요일 5km 기록 측정 준비"}

# HY5 closed on Fri 12/11: that day is a gym session instead, and Wednesday's upper weights move to it (the user, 2026-12-08:
# too tired after the Wednesday run to lift the same night; little running that week, so Friday adds a treadmill brick).
GYM_DAY = {D(2026, 12, 11): ([
    # 2026-12-11: left calf tight after the 12/10 Single, and the gym has no rower: upper body only, bike optional
    {"k": "weights", "t": "상체 웨이트 50분", "d": "HY5 휴무 · 헬스장 · 종아리 당김으로 러닝 없음 · 풀업 또는 랫풀다운 4×6–8 · 덤벨 벤치프레스 4×8–10 · 시티드 케이블 로우 3×10–12 · 덤벨 숄더프레스 3×8–10 · 컬 + 케이블 푸시다운 3×12 · 레터럴 레이즈 3×15 · 케이블 크런치 + 행잉 니 레이즈 3세트", "key": True},
    {"k": "free", "t": "실내 사이클 15분", "d": "종아리가 괜찮을 때만 · 1분 세게 + 1분 천천히 × 6", "opt": True},
], 0)}
NO_WED_UPPER = {D(2026, 12, 9)}                  # upper weights moved to GYM_DAY that week

# Rainy days: the round-trip run is skipped, no make-up, and the gym is reached by bus or bike (the user's rule, 2026-11-25)
RAIN = {D(2026, 12, 10): "비 · 보충 없음"}
RAIN_BIKED = {D(2026, 12, 10)}                   # rode the bike there and back anyway (the user, 2026-12-10)

# Weeks whose weekend jog is on Sunday because Saturday has no time (the user, 2026-12-10: Seoul from the morning on 12/12)
JOG_SUNDAY = {D(2026, 12, 7)}
# Days with no training at all, planned or not (the user, 2026-12-08: a work trip to Seoul on 12/7)
NO_TRAINING = {D(2026, 12, 7): "서울대 출장 · 운동 없음",
               D(2026, 12, 24): "저녁 약속 · 23:00 KTX로 서울 · 금요일 아침 조깅 준비물 미리 챙기기"}
# Days whose plan was rewritten by hand: (items, kcal, carb, run km added to the week, note for the week's run line).
# The week of 12/21 moved around (the user, 2026-12-22): HY5 has no Friday class, so the Single is on Tuesday; Thursday
# evening is taken; Monday and Tuesday were biked there and back, not run (the user, 2026-12-23); Christmas morning is a 12.25 km group jog in Seoul on about 5 hours of sleep.
DAY_SET = {
    D(2026, 12, 22): ([
        {"k": "hyrox", "t": "Hyrox Training · Single", "d": "17:50 · 전력 · 금요일 수업이 없어 화요일로", "key": True},
        {"k": "cycle", "t": "체육관 왕복 자전거 8.3km", "d": "갈 때 4km · 올 때 4.3km"},
    ], 2300, 270, 0, None),
    # 2026-12-24: a cold coming on, on medicine, cold weather: Wednesday's run and upper session were skipped (the user)
    D(2026, 12, 23): ([
        {"k": "rest", "t": "휴식 · 감기 기운", "d": "약 먹고 쉬기 · 트랙과 상체 웨이트 모두 쉼"},
    ], 2000, 200, 0, None),
    D(2026, 12, 25): ([
        {"k": "rest", "t": "휴식 · 감기 회복", "d": "크리스마스 조깅은 안 가기로 (2026-12-24)"},
    ], 2000, 200, 0, "감기로 러닝 쉬는 주"),
    D(2026, 12, 26): ([
        {"k": "free", "t": "휴식", "d": "예정 없음 · 감기 회복", "opt": True},
    ], 2000, 200, 0, None),
    # First HyRun week, as it turned out (the user, 2026-12-29): Monday rested (cold still there); HyRun's Tue/Thu bootcamp
    # starts in January (this week it was on Wednesday), so Tuesday is the WOD only; Wednesday 09:00 class is optional
    # (cleaning at 11, team dinner in the evening); Thursday evening date; Friday 1/1 no class, a 15 km long run instead;
    # Saturday the weekend class; Sunday rest before Monday's 400 m × 12.
    D(2026, 12, 28): ([
        {"k": "rest", "t": "휴식 · 감기 기운 남음", "d": "하이런 첫 수업은 화요일로"},
    ], 2000, 200, 0, None),
    D(2026, 12, 29): ([
        {"k": "hyrox", "t": "하이런 와드", "d": "18:30 · 하이런 첫 수업 · 부트캠프는 1월부터 월·목 · 머신 4400m 긴 와드라 RPE 7 · 어깨는 오버헤드 가볍게", "key": True},
    ], 2500, 320, 0, None),
    D(2026, 12, 30): ([
        {"k": "hyrox", "t": "하이런 09:00", "d": "아침에 감기·다리·잠 6시간 확인하고 가기 · RPE 7 · 11시 청소 · 저녁 회식", "opt": True},
    ], 2300, 270, 0, None),
    D(2026, 12, 31): ([
        {"k": "rest", "t": "휴식", "d": "저녁 약속 · 다음 날 롱런"},
    ], 2000, 200, 0, None),
    D(2027, 1, 1): ([
        {"k": "run", "t": "롱런 15km", "d": "신정 · 하이런 수업 없음 · 6:15–6:30 · 심박 150 이하 · 감기 뒤 첫 러닝이라 10km에서 몸 보고 12km로 줄여도 됨", "key": True},
    ], 2400, 300, 0, None),
    D(2027, 1, 2): ([
        {"k": "hyrox", "t": "하이런 09:00 주말반", "d": "7분 / 1분 × 4 · 푸시프레스는 가볍게 · 롱런 다음 날이라 RPE 8", "key": True},
    ], 2300, 270, 0, None),
    D(2027, 1, 3): ([
        {"k": "rest", "t": "휴식", "d": "금요일 롱런 · 토요일 수업 다음 · 화요일 크루 15km 지속주 전에 쉬기"},
    ], 2000, 200, 0, None),
    D(2026, 12, 27): ([
        {"k": "hyrox", "t": "모브 Hyrox 아침 운동", "d": "서울 대방역 근처 · 첫 방문 · 감기가 남아 있으면 RPE 7 · 오른쪽 어깨는 오버헤드 가볍게", "key": True},
    ], 2300, 270, 0, None),
}

days, weeks = {}, []
for monday, (commute, bonus, wed_run, wed_detail, recovery) in sorted(WEEKS.items()):
    label = week_label(monday)
    wknd = monday in WEEKEND
    extra = sum(v[1] for g, v in GYM_DAY.items() if monday <= g < monday + dt.timedelta(days=7))
    set_days = [v for g, v in sorted(DAY_SET.items()) if monday <= g < monday + dt.timedelta(days=7)]
    extra_set = sum(v[3] for v in set_days)
    hyrun = monday >= HYRUN_FROM
    commute = [wd for wd in commute if monday + dt.timedelta(days=wd) not in RAIN and monday + dt.timedelta(days=wd) not in NO_TRAINING]
    run_km = round(WED_KM[monday] + COMMUTE_KM * len(commute) + extra + extra_set, 1)
    if hyrun:
        run_km = round(WED_KM[monday] + LONG_KM[monday], 1)
    weeks.append({"label": label, "start": monday.isoformat(), "concept": CONCEPT[monday], "recovery": recovery, "run_km": run_km,
                  "run_note": ("왕복 러닝 %d회 %skm + 수요일 %skm" % (len(commute), km(COMMUTE_KM * len(commute)), km(WED_KM[monday])) + (" + 금요일 트레드밀 %skm" % km(extra) if extra else "") + "".join(" + " + v[4] for v in set_days if v[4]) + (" + 주말 조깅" if wknd else "")).replace("왕복 러닝 0회 0km + ", "").replace("수요일 0km + ", ""),
                  "bonus_km": round(COMMUTE_KM * len(bonus), 1)})
    if hyrun:
        weeks[-1]["bonus_km"] = 0                 # no gym round trips any more
        weeks[-1]["run_note"] = RUN_NOTE[monday] if monday in RUN_NOTE else "화요일 크루 %skm" % km(WED_KM[monday]) + " + 일요일 롱런 %skm" % km(LONG_KM[monday])
    for wd in range(7):
        d = monday + dt.timedelta(days=wd)
        items, kcal, carb = [], 2000, 200
        if d in DAY_SET:
            items = [dict(i) for i in DAY_SET[d][0]]
            kcal, carb = DAY_SET[d][1], DAY_SET[d][2]
        elif d in NO_TRAINING:
            items.append({"k": "rest", "t": "운동 없음", "d": NO_TRAINING[d]})
        elif d in GYM_DAY:
            items = [dict(i) for i in GYM_DAY[d][0]]
            kcal, carb = 2500, 320
        elif d in HOLIDAYS:
            items.append({"k": "rest", "t": "휴무 · " + HOLIDAYS[d], "d": "대체 훈련 없음"})
        elif hyrun:
            # January (the user, 2026-12-29): HyRun's bootcamp is Mon/Thu, and Tuesday is the running crew's session.
            if wd == 1:
                items.append({"k": "run", "t": wed_run, "d": "러닝크루 화요일 훈련 · " + wed_detail, "key": True})
                kcal, carb = 2500, 320
            elif wd in (0, 3):
                # Bootcamp only (the user, 2026-12-29): a WOD + bootcamp evening means leaving work at 17:40 for the night.
                how = "20:30 부트캠프 1시간 · 19:40쯤까지 일하고 출발 · 18:00쯤 가볍게 먹기" + (" · 회복 주라 RPE 7" if recovery else "")
                items.append({"k": "hyrox", "t": "하이런 부트캠프", "d": how, "key": True})
                kcal, carb = 2300, 270
            elif wd == 2 and d >= UPPER_FROM and not recovery:
                items.append({"k": "weights", "t": "상체 웨이트 40분", "d": "밤 헬스장 · 23시 전에 끝내기 · 풀업 또는 랫풀다운 4×6–8 · 가슴 받친 로우 3×10 · 덤벨 벤치프레스 3×8–10 · 레터럴 레이즈 3×15 · 컬 + 푸시다운 2×12 · 오른쪽 어깨가 아프면 벤치와 레터럴 레이즈는 빼기"})
                kcal, carb = 2200, 230
            elif wd == 2:
                items.append({"k": "rest", "t": "완전 휴식", "d": "화·목 사이 회복 · 연구 집중"})
            elif wd == 4:
                # No Friday run from January: the evening is taken and a morning jog is unrealistic (the user, 2026-12-29).
                items.append({"k": "rest", "t": "휴식", "d": "회복 주 · 푹 쉬기" if recovery else "토요일 09:00 수업 전에 쉬기"})
            elif wd == 5 and d in HYRUN_CLOSED:
                items.append({"k": "rest", "t": "휴식", "d": HYRUN_CLOSED[d]})
            elif wd == 5:
                items.append({"k": "hyrox", "t": "하이런 09:00", "d": "토요일 Hyrox Training · 전력", "key": True})
                kcal, carb = 2300, 270
            else:
                items.append({"k": "run", "t": "롱런 %skm" % km(LONG_KM[monday]), "d": "저녁 19:30쯤 출발 · 21시 전후로 끝내기 · 심박 150 이하 · 갑천·엑스포 평지 · 월·화 훈련이 이어져서 끝까지 천천히"})
                kcal, carb = 2300, 270
        elif wd in HYROX:
            name, how = HYROX[wd]
            key = wd == 4
            items.append({"k": "hyrox", "t": "Hyrox Training · " + name, "d": "17:50 · " + how, "key": key})
            if d == FIRST_DAY:
                items[-1]["first"] = True
            kcal, carb = 2300, 270
            if d in RAIN:
                items.append({"k": "rest", "t": "왕복 러닝 쉬기", "d": RAIN[d]})
            elif d in RUN_REST:
                items.append({"k": "rest", "t": "러닝 쉬기", "d": RUN_REST[d]})
            elif wd in commute:
                items.append({"k": "commute", "t": "체육관 왕복 러닝 %skm" % km(COMMUTE_KM), "d": "갈 때 %skm · 올 때 %skm · 심박 150 이하" % (km(COMMUTE_OUT), km(COMMUTE_BACK)) + (" · 끝에 " + STRIDES if wd == 0 else "")})
                kcal, carb = 2500, 320
            elif wd in bonus:
                items.append({"k": "commute", "t": "체육관 왕복 러닝 %skm" % km(COMMUTE_KM), "d": "보너스 · 컨디션 좋은 날만, 아니면 자전거", "opt": True})
            if (d not in RAIN or d in RAIN_BIKED) and not any(i["k"] == "commute" for i in items):     # no round-trip run: the class day is biked there and back
                items.insert(1, {"k": "cycle", "t": "체육관 왕복 자전거 %skm" % km(COMMUTE_KM), "d": "갈 때 %skm · 올 때 %skm" % (km(COMMUTE_OUT), km(COMMUTE_BACK))})
        elif wd == 2:
            items.append({"k": "run", "t": wed_run, "d": "17:50 트랙 · " + wed_detail, "key": True})
            if d not in NO_WED_UPPER:
                items.append({"k": "weights", "t": "상체 웨이트 45분", "d": "22:30 헬스장 · 23:30까지"})
            kcal, carb = 2500, 320
        elif wd == 5 and wknd and monday in JOG_SUNDAY:
            items.append({"k": "free", "t": "휴식", "d": "주말 조깅은 일요일로", "opt": True})
        elif wd == 6 and wknd and monday in JOG_SUNDAY:
            items.append({"k": "run", "t": "주말 조깅", "d": "심박 150 이하 · 평지 · 못 뛰면 보충 없음", "wk": True})
            kcal, carb = 2300, 270
        elif wd == 5 and wknd:
            items.append({"k": "run", "t": "주말 조깅", "d": "심박 150 이하 · 평지 · 일요일에 뛰어도 돼요 · 못 뛰면 보충 없음", "wk": True})
            kcal, carb = 2300, 270
        elif wd == 6 and wknd:
            items.append({"k": "free", "t": "휴식", "d": "토요일에 못 뛰었으면 오늘 주말 조깅", "opt": True})
        else:
            items.append({"k": "free", "t": "자유", "d": "뛰고 싶은 날만 조깅 · 한 달에 두 번쯤 롱런 10–12km", "opt": True})
        if d in KCAL_SET:
            kcal, carb = KCAL_SET[d]
        if MAINTENANCE[0] <= d <= MAINTENANCE[1]:
            kcal += 200
            carb += 50
        # protein 140 g a day, about twice body weight (the user, 2026-12-01; was 155): the 15 g go to carbs, kcal unchanged
        days[d.isoformat()] = {"week": label, "items": items, "kcal": kcal, "carb": carb + 15, "prot": 140, "fat": 65}
        if (d in RAIN and d not in RAIN_BIKED) or d in NO_TRAINING or d >= HYRUN_FROM:     # HyRun: by bus             # the site must not count a bike ride to the gym that day
            days[d.isoformat()]["bike"] = False

plan = {
    "updated": "2026-12-29",
    "race": {"name": "HYROX Incheon", "division": "Pro Single", "date": "2027-05-14",      # Pro Single is on Friday (the user, 2026-11-28)
             "date_note": "5/14 Fri · Pro Single 출전"},
    "goals": [
        {"label": "Hyrox Pro Single", "value": "1:15:00", "sub": "2027.05.14 · HYROX Incheon"},
        {"label": "10km", "value": "37:59–38:15", "sub": "3월 대회"},
        {"label": "Body", "value": "67–68kg", "sub": "체지방 10–12% · 2월 말까지"},
    ],
    "roadmap": [
        {"m": "12월", "from": "2026-11-23", "theme": "적응 + 페이스 찾기", "focus": "체육관 왕복 러닝으로 거리 쌓기 · 5km 기록 측정 · 프로 무게 시작"},
        {"m": "1월", "from": "2027-01-04", "theme": "거리 + 스피드", "focus": "하이런 월·목 부트캠프 · 화요일 러닝크루 지속주와 인터벌 · 수요일 상체 웨이트 · 일요일 롱런"},
        {"m": "2월", "from": "2027-02-01", "theme": "10K 대비 + 프로 무게", "focus": "1km 반복과 역치주 · 전 종목 프로 무게 · 감량 마무리"},
        {"m": "3월", "from": "2027-03-01", "theme": "10K 대회", "focus": "목표 페이스 훈련 · 하프 시뮬레이션 · 식사량 올리기"},
        {"m": "4월", "from": "2027-04-05", "theme": "레이스 리허설", "focus": "1km + 스테이션 반복 · 4/17 즈음 풀 리허설"},
        {"m": "5월", "from": "2027-05-03", "theme": "조절 후 출전", "focus": "양 줄이고 강도는 짧게 · 5/14 Fri Pro Single"},
    ],
    "races": [      # newest first; "event" groups races for the personal-best mark
        {"date": "2025.11.08", "name": "HYROX Seoul", "event": "Hyrox · Open Single", "result": "1:15:00"},
        {"date": "2025.05.17", "name": "HYROX Incheon", "event": "Hyrox · Open Single", "result": "1:22:46"},
        {"date": "2025.04.27", "name": "서울하프마라톤", "event": "Half Marathon", "result": "1:33:52"},
        {"date": "2024.11.17", "name": "손기정 마라톤", "event": "10km", "result": "38:15"},
        {"date": "2023.11.19", "name": "손기정 마라톤", "event": "10km", "result": "39:14"},
        {"date": "2023.11.05", "name": "JTBC 마라톤", "event": "Full Marathon", "result": "3:28:06"},
        {"date": "2023.10.08", "name": "서울레이스", "event": "Half Marathon", "result": "1:36:16"},
    ],
    "paces": PACES,
    "targets": {"bed": "1:30", "wake": "9:00", "sleep": "7:30"},
    "weeks": weeks,
    "days": days,
}
with open(out_dir + "/plan.json", "w", encoding="utf-8", newline="\n") as f:
    json.dump(plan, f, ensure_ascii=False, indent=1)
print("plan.json:", len(weeks), "weeks,", len(days), "days")
for w in weeks:
    print(" ", w["label"], w["start"], w["run_km"], "km", "(+%g)" % w["bonus_km"], "회복" if w["recovery"] else "")
