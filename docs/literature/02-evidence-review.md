# Part B. 근거 검토 (Evidence review)

작성일 2026-12-15. 상태: pass 1(조사), pass 2(원문 재확인), pass 3(반증 시도)을 마친 판이다. 각 pass의 기록과 확인하지 못한 항목은 `03-review-log.md` §4, §5, §S에 있다.

## 0. 읽는 법

**표시(mark).** 모든 논문 행에 아래 셋 중 하나를 붙인다.
- **[full text read]**: 논문 본문(PDF, 학위논문, 저자 페이지)을 열어 그 숫자가 있는 구절을 직접 읽었다. 읽은 절·표·그림을 같은 행이나 비고에 적는다. 일부 절만 읽었으면 "읽은 곳"에 적는다.
- **[abstract only]**: 초록, 검색 발췌문, 랜딩 페이지만 봤다. 이 행의 숫자는 초록에 적힌 숫자이고 본문 표로 확인하지 않았다.
- **[secondary: cited by X]**: 다른 논문이 설명한 내용만 안다.

**근거 강도.** strong = 서로 독립인 여러 논문의 본문을 읽고 숫자를 확인했다. moderate = 본문을 읽은 논문이 한두 편이거나, 초록 수준의 논문 여러 편이 같은 방향을 가리킨다. weak = 한 편, 초록뿐, 또는 간접 증거. not found = 찾지 못했다(탐색 범위는 `03-review-log.md`의 질의 목록).

**숫자를 비교할 때의 규칙.** 표의 숫자는 설정이 서로 다르다. 같은 열에 있어도 같은 척도가 아니다. 각 행의 "손실의 기준(baseline)"과 "지표"를 같이 읽어야 한다. 서로 다른 설정의 숫자를 한 줄로 비교하는 문장은 쓰지 않았다.

## 1. 한눈에 보는 답

| 질문 | 답 (한 줄) | 근거 강도 |
|---|---|---|
| Q1 피커 blocking의 크기와 원인 | 지표가 서로 달라 한 범위로 합칠 수 없다. 처리량 손실은 해석 모형에서 4%(random 보관, 2명)에서 75%(class-based, 33명)까지(Huber), 경로 시간 중 상호작용 지연은 0.5%에서 15.8%까지(Schrotenboer, 2~4명), pick당 시간 증가는 6.0~9.4%(Koreis, 실데이터)다. 좁은 통로, 피커 수, 보관 정책(class-based가 더 나쁨), 경로 정책, pick density가 원인으로 반복해서 나온다. 6~8명, 양방향 1.47 m 통로, 지게차 2대 조건의 실측·시뮬레이션 숫자는 찾지 못했다. | 크기: moderate(설정별), 원인: moderate, 계획 연구의 설정에 대한 직접 숫자: not found |
| Q2 혼잡을 고려한 경로·배치·순서·출발 결정 | 계획 시점에 (한 번) 정하는 방법이 여럿 있다. 가장 가까운 것은 Schrotenboer et al. 2017(다른 피커의 계획 경로를 알고 한꺼번에 계획)과 Hahn & Scholz 2017(대기 지시). 모두 계획 정보를 완전히 안다고 가정하고, 학습 방법은 아니다. | moderate |
| Q3 학습 방법 | 사람 피커의 통로 blocking을 학습한 비교는 찾지 못했다. 학습 방법의 비교 대상은 대부분 "예측 없음"이나 저자가 만든 단순 규칙이고, 같은 정보를 준 분석 모형(analytic)과의 비교는 없다. | moderate (본문을 읽은 논문 6편 + 초록 수준 다수) |
| Q4 gap claim 1 | **좁혀졌다(narrowed), 아직 서 있다.** 부분 요소는 모두 따로 있다. 합친 비교는 찾지 못했다. | moderate (부재 주장이라 상한이 있다) |
| Q4 gap claim 2 | **아직 서 있다(still standing).** 정보 수준을 바꾸면서 알고리즘을 고정한 사람 피커 연구는 찾지 못했다. | weak–moderate (부재 주장) |
| Q5 피커와 지게차의 혼합 교통 | 지게차끼리의 blocking, 피커와 AGV의 혼잡, 안전 규칙의 비용은 있다. 좁은 양방향 통로에서 피커와 지게차의 상호 방해를 정량화한 연구는 찾지 못했다. | weak |
| Q6 한 번 정하는 결정의 이름 | 표준 이름은 없다. "static/offline", "non-interventionist(pick list 고정)", "batches cannot be interrupted"로 불린다. 이 가정 자체는 표준이다. | moderate |

## 2. Q1. blocking(막힘)으로 인한 손실의 크기와 원인

### 표 1. 숫자와 그 설정

열: 통로 / 피커 수 / 배치 / 경로 / 보관 / pick density / 손실의 기준 / 지표 / 숫자와 출처 / 방법 / mark. 비교 가능한 행은 같은 기준·지표를 쓴 행뿐이다. 서로 다른 행의 숫자를 합쳐 "x%에서 y%"로 말하지 않는다.

| id | 논문 | 통로 | 피커 수 | 배치 | 경로 | 보관 | pick density | 손실의 기준 | 지표 | 숫자 (출처 위치) | 방법 | mark |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Q1-1 | Huber 2011, KIT 박사논문, [doi](https://doi.org/10.5445/ksp/1000024813), [PDF](https://publikationen.bibliothek.kit.edu/1000024813/1936202) | 좁은 통로, 세그먼트당 피커 1명(추월 불가) | K = 1~33 (각주 2) | 예시 계: 10통로, 통로당 10세그먼트 | (예시 계에서는 적지 않음) | random / within-aisle class-based | 1/20 | 같은 계에서 혼잡을 무시한 처리량 | 처리량 손실 (throughput loss) | random: K=2 약 4%, K=5 약 10%, K=33 약 45%. class-based: K=2 약 6%, K=5 약 16%, K=33 75%, K=21~25에서 포화 후 감소 (§6.2.2–6.2.3, Fig. 6.6, 6.7). 실험 17,820건 전체 평균 30.81%, 80% 넘는 실험이 15% 이상 손실 (§6.2.1) | 해석적 대기행렬 모형 + 시뮬레이션 검증 | [full text read] (ch. 6.2) |
| Q1-2 | Hahn & Scholz 2017, FEMM WP 2017/06, [PDF](https://fww.ovgu.de/fww_media/femm/femm_2017/2017_06.pdf) | 좁은 통로 | k = 3, 5, 7, 10 | 1~3 블록 | S-shape / LKH | random, class | (표 참조) | 막힘 없는 처리 시간 | 전체 처리 시간 중 대기 비율 | **기존 대기 규칙 아래에서의 대기**: A1(통로당 1명) 평균 10.9%(S-shape), 12.3%(LKH), A2 평균 4.7%, 6.0%. 최대 셀 A1 61.7% / 62.2%, A2 22.2% / 28.6% (§4.3, 표 1–3). "최대 62%"는 파라미터 격자의 최댓값이고 대표값이 아니다 | 시뮬레이션, 결정론적 시간 | [full text read] (§2, §4.1–4.3, 표 1–3, §6.2) |
| Q1-3 | Elbert, Franzke, Glock, Grosse 2015, WSC, [PDF](https://www.informs-sim.org/wsc15papers/441.pdf) | 통로당 최대 3명, 창고 안 최대 3명 | 3 | 10통로 × 100제품, 주문당 20 pick | 216개 경로 조합 | (적지 않음) | 20 s/pick | 같은 조합의 blocking 없는 시간 | 자기 처리 시간 중 blocking 비율 | SSS 11.4% (100.277/882.659), RRR 17.5% (185.032/1055.870), LLCb 6.3% (50.431/800.946) — 내가 Fig. 3 표에서 다시 계산 | 시뮬레이션 | [full text read] (§3.2, §4, Fig. 3, Fig. 6) |
| Q1-4 | Schrotenboer, Wruck, Roodbergen, Veenstra, Dijkstra 2017, IJPR, [doi](https://doi.org/10.1080/00207543.2016.1206982) | 통로 내 근접·교차 지연 | 2 또는 4 | 소·대 창고 | 피커별 독립 계획(HGA) | — | 결정론적 | 지연 0인 경로 시간 | 총 경로 시간 중 상호작용 지연 | 상호작용을 고려하지 않고 계획하면 지연은 총 경로 시간의 0.5~3.4%(2명), 6.3~15.8%(4명). 소창고 4명 13.4~15.8%, 대창고 6.3~7.9% (§5.2) | 시뮬레이션 인스턴스 | [full text read] (§2.2, §3, §4, §5.2 앞부분; 5.2 표 일부는 읽지 않음) |
| Q1-5 | Hong 2015, IEMS 14(3), [doi](https://doi.org/10.7232/iems.2015.14.3.289) | 2통로, 10통로 | (시나리오별) | — | — | RBP class-based | — | random 보관 | 생산성 손실 | 5.3~9.6% (Observation 3) | 시뮬레이션(시나리오당 50회) | [abstract only] (실험 설계와 관찰 문장은 검색 발췌로 봄) |
| Q1-6 | Dauod, Yilmaz, Yoon 2018, Procedia Manuf. 17, [doi](https://doi.org/10.1016/j.promfg.2018.10.084) | 일방통행 통로, 지게차형 피커 | 5~30 | 5~20통로 | TSP, 통신 없음 | — | pick 시간 지수분포 평균 30 s | 혼잡 없는 시간 | 총 시간 중 혼잡 비율 | 기준 계에서 혼잡이 총 시간의 15.5~33.8% (표 2 9행, 내가 계산. 예: 5통로 10명 28.93/93.32 = 31.0%) | 시뮬레이션 | [abstract only] (거의 본문 전체가 검색 발췌로 왔지만 PDF는 못 열었다. pass 2에서 재확인) |
| Q1-7 | Hong, Johnson, Peters 2012, EJOR 221(3), [RePEc](https://ideas.repec.org/a/eee/ejores/v221y2012i3p557-570.html) | (초록에 적지 않음) | — | — | — | — | — | FCFS 배치 | 총 회수 시간 | IBM이 총 회수 시간을 5~15% 줄이며 주된 이유는 blocking 감소 (초록) | 시뮬레이션 | [abstract only] |
| Q1-8 | Rybickova, Drabek, Jansky, Skolilova 2026, Amfiteatru Econ. 28(71), [doi](https://doi.org/10.24818/ea/2026/71/273) | **넓은 통로**, 지게차·전동 팔레트 트럭이 인접 위치에서 방해 | — | 체코 소매 DC | — | p-dispersion 배정 | — | 기존 배정 | 작업 시간 | 8.85 h → 7.83 h = −11.53% (내가 다시 계산 11.53%) | Simio 시뮬레이션 20회 | [abstract only] |
| Q1-9 | Koreis & Klumpp 2026, IJPE 295:109928, [doi](https://doi.org/10.1016/j.ijpe.2026.109928), [PDF](https://re.public.polimi.it/retrieve/2a5f5969-6072-4ad1-93b5-c8e1db8a9c4d/IJPE%202026.pdf) | **넓은 통로(3.85 m)**, 같은 통로에서 수동·자율 산업용 트럭과 AGV가 피커와 함께 움직임 | 실제 DC, 49통로 | 통로 하나에 pick 위치 120개 | — | 실제 | — | 회귀 기준 pick 이벤트 | pick 이벤트당 task performance time | pick-column blocking 계수 0.090 → +9.4%, within-aisle blocking 0.058 → +6.0% (e^β−1, 모형 2). AGV 보조와의 상호작용 계수 −0.035 → 해당 blocking이 있는 pick의 시간이 3.4% 더 짧다(모형 3). 2.1%는 확인하지 못했다(§4.4까지 읽었고 결과 표는 읽지 못함). 통로 안 동시 피커 수는 대부분 4~6명, 피크에서 10명 초과 (§3.2). 논문은 AGV가 전용 통로에 배치됐다고 쓰면서 동시에 같은 통로에서 함께 움직인다고도 쓴다. 두 문장이 어떻게 양립하는지는 확인하지 못했다 | 실데이터 490,398 pick 이벤트(2023), 혼합효과 회귀 | [full text read] (§3.1, 모형 2·3 결과 일부) |
| Q1-10 | Kłodawski, Jachimowski, Jacyna-Gołda, Izdebski 2018, Int. J. Simul. Model. 17(3), [doi](https://doi.org/10.2507/ijsimm17(3)438) | 매우 좁은 통로, narrow-aisle order picker truck, 추월·방향 전환 불가 | 3, 6, 9, 12 | 3블록 × 9통로, 팔레트 2,160개 | S-shape | random, class-based, volume-based | (적지 않음) | 효율, blocking 시간 | 피커 수가 늘면 blocking 시간이 항상 늘고 효율 증가가 둔해짐. "travel time (free ride time and blocking time) was about 42 % of whole time" (한 설정에서 이동 시간 전체 중 blocking 비중은 읽지 못함) | 시뮬레이션, 약 150개 변형 | [abstract only] (초록과 가정 절 발췌; 숫자 표는 읽지 않음) |

**2차 출처로만 아는 숫자.** Gue, Meller, Skufca 2006(IISE Trans 38(10))은 pick density가 높을 때 혼잡이 덜 문제라고 했다 [abstract only]. Huber 2011 ch. 3은 혼잡이 가장 심한 pick density를 Gue 2006에서 약 0.33~0.37, Parikh & Meller의 pick-face 모형에서 0.628~0.653이라고 옮기고, Parikh & Meller 2009가 같은 위치를 반복해 pick하면 blocking이 2.5%에서 9%로 오른다고 옮겼다 [secondary: cited by Huber 2011]. Meller & Thomas 2016은 80개 bin 통로에서 작업자를 2명에서 50명으로 늘리면 추가 작업자의 lines/hour 이득이 점근적으로 줄어든다고 보고했다 [abstract only] (검색 발췌).

### 해석

1. **크기.** 본문을 읽은 숫자(Huber, Hahn & Scholz, Elbert, Schrotenboer)는 계획 연구의 설정(6~8명, 좁은 양방향 통로)과 정확히 같은 설정이 아니다. Huber의 해석 모형은 random 보관, K=2에서 약 4%, K=5에서 약 10%를 준다. 계획 문서가 인용하는 "공개된 2~5명에서 4~10%"는 이 Huber 값과 같다. 이 숫자는 한 개의 예시 계(10통로 × 10세그먼트, pick density 1/20)에서 나왔다. 계획 연구의 시뮬레이션 손실 약 35%(8명)는 Huber의 K=8 값과 같은 정의로 계산되지 않았다. Huber는 K=8의 숫자를 본문에서 주지 않는다. 따라서 "시뮬레이션 손실이 공개 숫자보다 크다"는 문장은 설정 차이를 설명하기 전에는 쓸 수 없다.
2. **원인.** 반복해서 나오는 원인은 다섯 가지다. (a) 통로 폭: 세그먼트당 피커 1명인 좁은 통로(Huber), 넓은 통로에서는 블로킹이 지게차·팔레트 트럭 쪽에서 나온다(Rybickova, Bahrami et al. 2017 [abstract only]). (b) 피커 수: Huber에서 K가 늘면 손실이 오르고 어느 K에서 총 처리량이 포화한다. (c) 보관 정책: class-based는 random보다 손실이 크다(Huber K=2, 5, 33; Hong 2015 5.3~9.6%; Bahrami 2017). (d) 경로 정책: Elbert에서 같은 3명이라도 조합에 따라 blocking 비율이 6.3%에서 17.5%까지 달라진다. (e) pick density: 중간 값에서 혼잡이 최대(Gue 2006 via Huber).
3. **지표 주의.** Huber는 "처리량 손실", Hahn & Scholz는 "대기가 전체 처리 시간에서 차지하는 비율"(기존 대기 규칙 아래), Elbert는 "blocking 시간/자기 처리 시간", Schrotenboer는 "경로 시간 중 지연 비율"을 쓴다. 이 네 지표는 서로 환산되지 않는다.

**근거 강도: 크기 moderate(설정별로만), 원인 moderate, 6~8명·양방향 1.47 m·지게차 2대 설정의 직접 숫자 not found.**

## 3. Q2. 혼잡을 고려한 경로·배치·순서·출발 결정

### 표 2

| id | 논문 | 설정 | 결정 | 언제 정하나 | 가정한 정보 | 기준(baseline) | 이득과 지표 | 검증 | mark |
|---|---|---|---|---|---|---|---|---|---|
| Q2-1 | Schrotenboer et al. 2017, IJPR, [doi](https://doi.org/10.1080/00207543.2016.1206982) | 반품이 있는 피커-투-파츠, 동시에 출발하는 m명, 통로 상호작용 지연 | 피커 m명의 경로를 지연 포함해 함께 계획(HGA-I) | **계획 시점에 한 번**(출발 시 고정) | 모든 경로와 결정론적 이동·pick 시간(경로를 일정 속도로 따라가며 지연 계산) | HGA: 각 경로를 따로 계획 | 소창고, 4명에서 총 경로 시간 최대 14.4% 감소 (§5.2) | 시뮬레이션 인스턴스만 | [full text read] (§2.2, §3, §4, §5.2 앞부분) |
| Q2-2 | Hahn & Scholz 2017, FEMM WP 2017/06, [PDF](https://fww.ovgu.de/fww_media/femm/femm_2017/2017_06.pdf) | 좁은 통로, 경로는 이미 정해져 있고 결정은 대기 지시뿐 | 대기 지시(TBB) | 계획 시점에 한 번(오프라인) | 모든 경로, 모든 시간 | A1(통로당 1명, 입구에서 대기), A2(늦게 출발한 피커가 대기) | 대기 시간 평균 72.6% 감소(A1 대비, 범위 39.5~95.8), 43.2% 감소(A2 대비, 12.4~61.9). k=3에서 50.0%, k=10에서 41.1% (§6.2, 표 4–5) | 시뮬레이션, 결정론적 | [full text read] (§6.2, 표 4–5) |
| Q2-3 | Elbert et al. 2015, WSC, [PDF](https://www.informs-sim.org/wsc15papers/441.pdf) | 3명, blocking 있음, 우선 규칙(다음 pick까지 거리가 짧은 쪽이 우선) | 피커별 경로 정책 조합 | 한 번(조합 선택) | 정책 조합 | 216개 조합 | 최선 조합 LLCb 800.946 s, 최선 단일 정책 조합 LLL 824.181 s(순위 48위). 차이 2.8%(내가 계산 (824.181−800.946)/824.181). **주의:** 같은 연구 그룹의 후속 논문 Franzke et al. 2017(IJLM, [doi](https://doi.org/10.1108/ijlm-04-2016-0095))은 보관 배정까지 넣은 확장 시뮬레이션에서 "모든 피커에게 같은 경로 정책을 줄 때 평균 처리 시간이 가장 짧다"고 보고한다 [abstract only]. 두 논문의 결론이 어긋나므로 "피커마다 다른 정책이 최선"은 일반 결론으로 쓰지 않는다 | 시뮬레이션 | [full text read] |
| Q2-4 | van Gils, Caris, Ramaekers 2017 HMS / 2018 WSC, [PDF](http://www.msc-les.org/proceedings/hms/2017/HMS2017_53.pdf) | 실제 좁은 통로 창고 | 보관 + 배치 + 경로 + 피커 일정을 함께 | 계획 시점 | 알려진 주문 | 3D across-aisle 보관 + 통로당 1명 제한의 return routing | 총 주문 처리 시간 298,921 s → 247,082 s, −17.3% (표 6, 내가 다시 계산 17.34%). 대기 시간을 포함하지만 blocking만의 효과가 아니다 | 시뮬레이션 | [full text read] (§5.3, 표 6) |
| Q2-5 | Hong, Johnson, Peters 2012 EJOR / 2014 WSC 424 / 2016 FSMJ, [WSC PDF](https://informs-sim.org/wsc14papers/includes/files/424.pdf) | bucket brigade(작업 구간 인계), 트롤리 피커 아님 | 배치 구성과 출시 순서(IBM / IBMB) | 배치 형성·출시 시점 | 주문 | FCFS 등 | 본문 문장: "standard picking situation"에서 IBMB가 picker blocking을 64.4~91.1% 줄이고 blocking 시간은 0.97~1.38%(FCFS 4.75~5.05%), 이용률 +2.14~6.98%. 표 1에서 64.40과 91.11은 서로 다른 시나리오 행(20 batch와 Small-OPS 40)의 값이라서 이 범위는 시나리오와 배치 크기를 가로지른 최소·최대이고 한 설정의 값이 아니다. 본문 1.38%는 표의 Fast-walk 행 1.39와 0.01 어긋난다 (WSC 2014 확장 초록 본문과 표 1) | 시뮬레이션 | [full text read] (WSC 2014 확장 초록 3쪽; 2012 EJOR 본문은 읽지 않음) |
| Q2-6 | Dauod, Yilmaz, Yoon 2018, [doi](https://doi.org/10.1016/j.promfg.2018.10.084) | 일방통행 통로, 5~30명 | 분산 조정 프로토콜(통신, 합의) | **이동 중 재계획** | 피커 간 통신 | TSP 경로, 통신 없음 | 총 시간 −10.4%, 혼잡 −62.6%, 이동 +9.6% (초록과 표 2; 본문 문장은 10.52% / 62.5%, 표 2에서 내가 계산하면 10.37% / 62.56%) | 시뮬레이션 | [abstract only] |
| Q2-7 | Dauod & Won 2021, IJPR 60, [doi](https://doi.org/10.1080/00207543.2021.1961037) | 동적 주문 | 배치와 경로를 계속 수정(tabu search), 혼잡 시간 포함 | 이동 중 재계획 | 도착하는 주문 | online order picking | "significant tardiness savings"(초록) | 시뮬레이션 | [abstract only] |
| Q2-8 | Chen, Wang, Xie, Qi 2016, J Intell Manuf 27(2), [doi](https://doi.org/10.1007/s10845-014-0871-1) | 다블록 피커-투-파츠 | 피커별 ACO 기본 경로 + 조정 규칙 | 이동 중 | 실내 위치 정보와 정보 공유 | (초록에 기준 없음) | "effective"(초록) | 시뮬레이션 | [abstract only] |
| Q2-9 | Torrealba-Gonzalez, Feillet, Ogier, Semet 2024, [HAL](https://hal.science/hal-04865835) | 피커-투-파츠, 서브통로당 피커 수에 따른 시간 이산 지연 함수 | 배치 + 경로 통합(JOBPRP), column generation | 계획 시점 | 모든 계획 | — | 초록 수준만 | — | [abstract only] (확장 초록 읽음, 결과 표는 읽지 않음) |
| Q2-10 | Ballestín et al. 2013, CIE, [doi](https://doi.org/10.1016/j.cie.2013.09.020) | 지게차 기사 | 주문 목록을 처음에 주는 방식(static)과 하나씩 주는 방식(dynamic), RFID 실시간 정보 있음/없음 | 두 방식 | 실시간 위치 정보 | 같은 휴리스틱을 정보 없이 | (초록에 숫자 없음) | 시뮬레이션 | [abstract only] |
| Q2-15 | Pan, Li, Qu, Ding, Wu, Huang 2025, Swarm Evol. Comput., [doi](https://doi.org/10.1016/j.swevo.2025.102109) | 좁은 통로 order picking, 혼잡 고려 | 배치와 경로의 동적 통합 최적화 | "dynamic"(제목). 언제 재계획하는지는 읽지 못했다 | 읽지 못함 | 읽지 못함 | 읽지 못함 | 읽지 못함 | [abstract only] (제목·저자·참고문헌 목록만; 참고문헌에 Hong 2012, Hong 2015, Chen 2013·2016, Gue 2006, Parikh & Meller 2009·2010, Giannikas 2017이 있다) |
| Q2-16 | Chen, Wang, Qi, Xie 2013, CAIE 66(1), [doi](https://doi.org/10.1016/j.cie.2013.06.013) | 두 명의 피커, 혼잡 | ACO 경로 | (읽지 못함) | (읽지 못함) | — | — | — | [abstract only] (서지만 확인: Pan 2025와 Schrotenboer 2017의 참고문헌에 있음) |

### 보관 배정 쪽 대책 (결정이 경로가 아니라 slotting인 연구)

| id | 논문 | 설정 | 결정 | 숫자 | mark |
|---|---|---|---|---|---|
| Q2-11 | Clausen et al. 2013, WSC 303, [PDF](https://www.informs-sim.org/wsc13papers/includes/files/303.pdf) | 좁은 통로 지게차 4만 팔레트, 지게차끼리 | 통로를 번갈아 쓰는 보관 배정 | blocking 시간 57%(비적재), 64%(적재) 감소. 같은 논문에서 task 배정(double cycle)은 비적재 이동을 24.2% 줄이지만 전체 처리 시간은 3.2%만 준다 | [full text read] (로컬 PDF 본문 문장) |
| Q2-12 | Rybickova et al. 2026, [doi](https://doi.org/10.24818/ea/2026/71/273) | 넓은 통로 | p-dispersion 배정 | 작업 시간 −11.53% | [abstract only] |
| Q2-13 | Cordeau et al. 2025, IJPR 63(7), [doi](https://doi.org/10.1080/00207543.2024.2401901) | 도매 DC, man-aboard 차량, 혼잡 있는 DES | 보관 배정 + 보충 | 생산성 약 17% 향상 | [abstract only] |
| Q2-14 | El baz et al. 2025 INSPIRE, [doi](https://doi.org/10.1109/inspire67328.2025.11300596) | 지게차, 좁은 일방통행 통로 | 학습된 slotting 구성 | blocked time 30% 넘게 감소 | [abstract only] |

### 해석

- **계획 연구와 가장 가까운 결정 구조는 "한 번 정하고 고정"하는 Schrotenboer와 Hahn & Scholz다.** 둘 다 모든 경로와 시간을 결정론적으로 안다고 가정하고 오프라인에서 최적화한다. 계획 연구의 M1/M2/M3는 같은 정보(다른 피커의 발급된 계획)를 쓰지만 기댓값 대기시간을 후보 경로에 더해 argmin을 하므로 구조가 다르다. 경로 후보를 공유 목록에서 고르고 대기 예측기만 바꾼다.
- **재계획형(Dauod 2018, Dauod & Won 2021, Chen 2016)은 정보 조건이 다르다.** 이동 중 위치·통신을 쓴다. 계획 연구의 L1(발급된 계획만)보다 높은 정보 수준이다.
- **Q2 전반에서 학습 방법은 거의 없다.** 학습이 들어가는 것은 Q3 표에 따로 정리했다.

**근거 강도: moderate.** 본문을 읽은 논문은 Schrotenboer, Hahn & Scholz, Elbert, van Gils (4편)이고, 나머지는 초록 수준이다.

## 4. Q3. 학습 방법

### 표 3

열 "같은 정보?"는 학습 쪽과 비교 대상이 같은 입력을 받았는가이고, "기준 튜닝?"은 비교 대상의 하이퍼파라미터·규칙 선택을 학습 쪽만큼 공들였는가다. 읽지 못한 부분은 unclear로 적었다.

| id | 논문 | 학습이 하는 일 | 모형 | 비교 대상 | 같은 정보? | 기준 튜닝? | 결과 (위치) | mark |
|---|---|---|---|---|---|---|---|---|
| Q3-1 | Bayram, Baloch, Gzara, Elhedhli 2022, INFORMS J Optim., [doi](https://doi.org/10.1287/ijoo.2021.0066) | 배치 처리 시간 예측(최적화 안에서) | 선형 회귀, random forest | (초록에는 기준 없음) | unclear | unclear | 주문당 7~8분 절감, 일일 처리 용량 +14.8% (초록) | [abstract only] — INFORMS PDF는 HTTP 403, 세 번 시도했으나 초록과 참고문헌만 왔다 |
| Q3-2 | Gabellini et al. 2024, CIE, [doi](https://doi.org/10.1016/j.cie.2024.110175) | 학습·피로를 고려한 배치 picking 시간 예측 → GA 배정 | CatBoost | 다른 회귀 모형 | y (예측 입력 같음, 예측 비교에서) | unclear | CatBoost가 선형 대비 MAE −43.0%, XGBoost 대비 −2.8%. 혼잡은 입력 특징이 아니다 | [abstract only] (초록·방법·결과 발췌) |
| Q3-3 | Mahmoudinazlou et al. 2025, arXiv 2408.01656 (COR), [arXiv](https://arxiv.org/abs/2408.01656) | 단일 자율 picking 장치의 동적 경로 | DRL (Q-learning 계열로 서술됨, 격자 탐색으로 하이퍼파라미터 선택, 표 4) | S-shape, largest-gap + 두 선행 연구의 5개 구성(표 3), FCFS 배치 | 대체로 y (같은 주문 흐름), 단 DRL은 동적 재경로를 허용하고 일부 기준은 고정 pick list | n (기준 튜닝은 적지 않음; DRL만 격자 탐색) | 도착률 0.09에서 이행률 98% 대 82% (초록). 본문 서론은 "order throughput time을 420% 줄인다"고 쓴다. 100%를 넘는 감소율은 정의상 성립하지 않으므로 이 문장은 쓰지 않는다 | [full text read] (§1, §5.1, 표 3–4) |
| Q3-4 | Cals et al. 2021, arXiv 2006.09507, [arXiv](https://arxiv.org/abs/2006.09507) | 배치와 순서 결정(지연 최소화), shuttle식 AS/RS(수동 피커 아님) | PPO | 저자가 만든 규칙 20조합(표 6) 중 최선(LST + LST/POSB)으로 비교 | y (가정, 주문 정보 같음; 확인하지 않았다) | y 부분적: "fine-tune some existing heuristics"(§1)라 쓰고 최선 조합을 골랐다 | 시나리오 A에서 PPO가 우세(예: 330-5-8에서 지연 주문 0.54% 대 0.96%), 시나리오 B에서는 작은 인스턴스에서 규칙이 우세, 500 크기에서는 표준편차 2.89%로 유의하지 않음 (표 7) | [full text read] (§1, §5.3, §6 표 6–7) |
| Q3-5 | Krnjaic et al. 2024, arXiv 2212.11498, [arXiv](https://arxiv.org/abs/2212.11498) | 관리자 에이전트가 목표를 배정(계층 MARL), 사람 피커와 AGV 혼합 | 계층형 MARL | 산업 휴리스틱 FM, PDM(피커-투-굿), CTA(굿-투-퍼슨), 기본 MARL | unclear: MARL은 부분 관측, 규칙의 입력은 적지 않았다 | unclear: 산업 현장 규칙이라고만 적음 | pick rate (order-lines/h), 평균 ± 95% CI. Dematic 시뮬레이터 Large에서 FM 1230.2±5.1, CTA 1123.9±4.9, HIAC 1263.9±5.8로 학습 모형이 FM보다 2.7% 높다(내가 계산). Medium은 FM 1098.1, HIAC 1206.4 (표 I) | [full text read] (초록, §IV.B, 결과 문장) |
| Q3-6 | Begnardi et al. 2023, ACML/PMLR 222, [PDF](https://proceedings.mlr.press/v222/begnardi24a/begnardi24a.pdf) | 사람–로봇 협동 picking의 피커 목적지 선택 | GNN + PPO (EA-GNN) | 저자가 만든 휴리스틱 4개(GD, CD, 비용 기반 2개) | n: 규칙은 거리·비용만 쓰고 DRL은 그래프 특징 전체를 받는다 | unclear (파라미터 튜닝 언급 없음) | 학습 환경 Env 1에서 EA-GNN이 최선 휴리스틱(CC, GC, CD, GD 중)보다 55% 넘게, 그래프 없는 DRL 구조 Inv-FF보다 약 37% 좋다 (§5.3). Inv-FF는 규칙이 아니라 GNN 층을 뺀 DRL 변형(ablation)이다. 과제는 two-sided bipartite matching이며 통로 blocking 모형은 없다 | [full text read] (§5.2, §5.3) |
| Q3-7 | Smit, Bukhsh, Zhang, Pechenizkiy 2023, BNAIC, [PDF](https://bnaic2023.tudelft.nl/static/media/BNAICBENELEARN_2023_paper_31.b21015339de9e4ccc6a2.pdf) | 사람 피커와 로봇의 pick 위치 배정 | PPO | 회사 규칙, greedy, VI 기준 | unclear | unclear | 회사 규칙 대비 효율 최대 40%(35통로, 2,800위치), 총 pick 시간 23.6%, 작업량 SD 92% 개선 (확장 초록 본문) | [full text read] (3쪽 확장 초록) |
| Q3-8 | Wang et al. 2025, RCIM, [doi](https://doi.org/10.1016/j.rcim.2025.102959) | 동적 multi-tour 자동차 부품 picking | attention DRL | 12개 DRL, 7개 진화 알고리즘 | unclear | unclear | DRL 대비 최대 40.6%, 진화 알고리즘의 3% 이내. 혼잡은 일반 제약으로만 언급 | [abstract only] |
| Q3-9 | Cho, Kwak, Oh, Woo 2025, IFIP AICT (APMS), [Springer](https://link.springer.com/10.1007/978-3-032-03515-8_31) | 동적 사람 order picking | GAT + DRL | (읽지 못함) | unclear | unclear | — | [abstract only] (제목·저자·참고문헌만) |
| Q3-10 | arXiv 2402.03525, [arXiv](https://arxiv.org/abs/2402.03525), picker routing DRL | 단일 피커 경로 | attention + REINFORCE | (초록) | — | — | 통로 폭을 무시, 혼잡 없음 | [abstract only] |
| Q3-20 | Wang et al. 2025 (Kurly), CIE, [doi](https://doi.org/10.1016/j.cie.2025.111767) | 주문이 만들 박스 수를 예측한 뒤 박스 수를 줄이는 배치 정책 (보도자료 설명, 컨베이어 토트 정체) | 학습된 예측기(종류는 읽지 못함) + 최적화 | 기존 방식, 메타휴리스틱 | unclear | unclear | 보도자료 기준: 현장 실증에서 기존 대비 정체 최대 92% 감소, 메타휴리스틱 대비 33% 효율 개선 [secondary: 컬리 뉴스룸 2026-01-08, [link](https://newsroom.kurlycorp.com/pressrelease-axcenterreportcaie-260108/)]. 숫자는 논문에서 확인하지 못했다. 정체는 통로 blocking이 아니라 컨베이어 토트 병목이다. 논문의 초록은 보지 못했고 제목·저자만 봤다. 한국 기업 연구진 | [secondary: 컬리 뉴스룸 보도자료] |

### 로봇·AGV 쪽의 학습형·분석형 혼잡 예측 (Q4의 근거)

| id | 논문 | 학습/분석 | 입력 | 비교 대상 | 사람 피커? | mark |
|---|---|---|---|---|---|---|
| Q3-11 | Yu & Wolf 2023, ICRA, [doi](https://doi.org/10.1109/icra48891.2023.10161554) | 학습(ConvLSTM) | 과거 혼잡 + **계획 경로**(가우시안 점유 분포로 합침) | 예측 없는 플래너(처리량 +4.4%); 이동 시간 추정은 현재 생산 방식 대비 MAPE 30~40% 개선 | 아니오(로봇 수백~수천 대, 분류 센터) | [abstract only] (초록과 저자의 Amazon Science 블로그 설명; 본문 PDF는 찾지 못함) |
| Q3-12 | Asadi, Nowe, Ghofrani 2025, GECCO, [PDF](https://biblio.vub.ac.be/vubirfiles/137215611/3712256.3726339_1_.pdf) | 학습(CNN) | 계획 궤적에서 만든 가우시안 도착 확률 | 같은 분산 플래너에서 혼잡 회피 없음 | 아니오 | [full text read] (§3.4, §4, 표 1–4, Fig. 7): 특정 시나리오에서 800 step 후 완료 작업 76% 대 38%. 분석 모형과의 비교는 없다 |
| Q3-13 | Bhattathiri, Li, Kuhl 2021, WSC, [doi](https://doi.org/10.1109/wsc52266.2021.9715318) | 학습(딥러닝) | 다른 로봇의 시작·pick-up·drop-off 위치 | (초록에 기준 없음) | 아니오 | [abstract only] |
| Q3-14 | Li & Kuhl 2025, PMHR, [link](https://digitalcommons.georgiasouthern.edu/pmhr_2025/) | 학습(DQN, 가상 환경으로 가까운 미래 시뮬레이션) | 실시간 교통 | 단순 규칙 SPD, UNI, ZON | 아니오(AMR) | [abstract only] (실험 발췌) |
| Q3-15 | Street, Lacerda, Muhlig, Hawes 2020, AAMAS, [PDF](https://www.ifaamas.org/Proceedings/aamas2020/pdfs/p1314.pdf) | **분석(PRT)**: 모든 로봇 계획을 확률적 점유 예측으로 합침 | 계획 | 독립 최단 경로, MAPF(혼잡 없음) | 아니오 | [full text read] (초록, 틀, 실험) |
| Q3-16 | Liu et al. 2021, IEEE T-ASE, [PDF](https://ram-lab.com/papers/2021/liuzhe2021tase.pdf) | **분석**: 예측한 섹터별 로봇 수 M에서 traffic heat h = M/(C−M)를 만들어 경로 비용에 더함 (§III-B 식 5) | 예측 교통 | — | 아니오 | [full text read] (§III-B) |
| Q3-17 | Barnhart, Jacquillat, Schmid 2024, arXiv 2408.16890, [arXiv](https://arxiv.org/abs/2408.16890) | **분석** 혼잡 대리지표(최단 경로 비율)와 학습형 neighbourhood 선택 | 계획 | 혼잡 무시 해 | 아니오 | [full text read] (§5.4, 표 6, 로컬 PDF). 표 6에서 계산하면 혼잡 무시 해의 실현/계획 처리량 손실이 17.3~27.5%이고 문장이 말하는 "17~28%"와 맞는다. 혼잡 인식 해 대비 손실은 10.2~24.7%로 다르다 |
| Q3-18 | Han et al. 2024 ICRA ([doi](https://doi.org/10.1109/icra57147.2024.10610592)); Li, Ma, Yu 2025 RA-L ([doi](https://doi.org/10.1109/lra.2025.3551644)); Tan et al. 2026 ([doi](https://doi.org/10.1007/s44163-026-01760-9)) | 학습(ST-GNN, Monte Carlo, GAT + SAC) | 계획·할당 | 혼잡 무시 | 아니오 | [abstract only] |
| Q3-19 | Zheng et al. 2026, JAIR §6.4, [doi](https://doi.org/10.1613/jair.1.20611) | 학습(RL-RH-PP): 우선순위 순서 | 같은 정보 | DQ-RH-PP (거리 질의 휴리스틱) | 아니오 | [abstract only] (§6.4 발췌): "모든 설정에서 RL-RH-PP가 DQ-RH-PP보다 에이전트당 처리량이 높다", 단 Zhang et al. 2022의 학습 순서는 one-shot 설정에서 거리 휴리스틱보다 낮다고 인용 |

### 해석

- **표 3의 패턴.** 학습 방법의 기준은 (a) 예측이 없는 플래너(Yu & Wolf, Asadi), (b) 저자가 만든 단순 규칙(Cals, Begnardi), (c) 회귀 모형끼리(Gabellini)다. 같은 입력을 준 분석 모형과의 비교는 하나도 없다. 로봇 쪽에서 분석 모형을 쓴 논문(Street, Liu, Barnhart)은 학습 모형과 비교하지 않았고, 학습 모형을 쓴 논문(Yu & Wolf, Asadi)은 분석 모형과 비교하지 않았다.
- **기준 튜닝.** 규칙을 튜닝했다고 쓴 논문은 Cals(최선 규칙을 골랐다)뿐이다. 그나마도 그 결과 작은 인스턴스에서는 규칙이 학습 모형을 이겼다. 이것은 "튜닝된 규칙은 쉽게 지지 않는다"는 약한 증거다.
- **Mahmoudinazlou의 "420%"** 는 초록의 98% 대 82%와 같이 보면 숫자 정의가 불일치한다. 이 논문에서는 초록 숫자만 쓰고 본문 숫자는 쓰지 않는다.

**근거 강도: moderate.** 본문을 읽은 학습 논문은 Mahmoudinazlou, Cals, Krnjaic, Begnardi, Asadi 5편(일부 절만)이다. 나머지는 초록 수준이다.

## 5. Q4. gap claim

### Claim 1. "좁은 통로 수동 창고에서 피커 blocking에 대해 학습 정책을 훈련하고, 같은 관측을 받은 강한 규칙과 비교한 논문은 없다."

**판정: 좁혀졌다(narrowed). 아직 서 있다. 근거 강도 moderate.** 부재 주장이라 "찾지 못했다"이지 "없다"가 아니다. 탐색 범위는 `03-review-log.md`의 질의 목록(Q-001~Q-028과 pass 3)이다.

**주장 문구를 고쳐야 한다.** 계획 연구의 학습 팔은 정책이 아니라 **지도학습 대기시간 예측기**이고, 최종 결정은 argmin 구조에서 분석 팔과 같다. "학습 정책"이라는 문구는 RL 논문(Begnardi, Krnjaic)과 겹쳐 오해를 부른다. Part C에 같은 내용이 있다.

가장 가까운 논문과 계획 연구와의 차이:

| 논문 | 무엇이 가깝나 | 어디가 다른가 | 기준은 "예측 없음"인가 "같은 입력의 규칙/분석"인가 | mark |
|---|---|---|---|---|
| Schrotenboer et al. 2017 | 사람 피커, 통로 상호작용, 출발 시점에 다른 피커의 계획을 알고 한 번 계획 | 학습 없음, 결정론적 지연 모형, 시뮬레이션 인스턴스 | 각 경로를 따로 계획(예측 없음) | [full text read] |
| Hahn & Scholz 2017 | 좁은 통로, 한 번 정한 경로 + 대기 지시 | 결정이 대기 지시, 학습 없음, 결정론적 | 기존 대기 규칙 A1, A2 | [full text read] |
| Dauod et al. 2018 | 사람 피커(지게차형), 혼잡, 시뮬레이션 | 일방통행 통로, 이동 중 통신, 학습 없음 | 통신 없는 TSP | [abstract only] |
| Bayram et al. 2022 | 수동 창고, 실데이터, 학습된 시간 예측기가 배치 결정 안에 들어감 | 예측 대상이 배치 처리 시간이고 좁은 통로 blocking 모형이 아님. 기준 정보 불명 | unclear | [abstract only] |
| Yu & Wolf 2023 | 다른 에이전트의 **계획 경로**에서 학습한 지연 예측이 경로 선택에 들어감 | 로봇 수백~수천 대, 사람 피커 아님, 분석 모형과 비교 없음 | 예측 없는 플래너 | [abstract only] |
| Asadi et al. 2025 | 같은 구조(계획 궤적 → CNN → 수정 A*) | 로봇, 격자 | 혼잡 회피 없는 같은 플래너 | [full text read] |
| Street et al. 2020 | **분석적** 예측(PRT)이 계획에서 만들어짐 | 로봇, 학습 없음 | 독립 최단 경로, MAPF | [full text read] |
| Wang et al. 2025 (Kurly) | 보도자료에 따르면 학습된 박스 수 예측이 배치 결정에 들어가고 목적이 현장 정체 감소 | 정체가 컨베이어 토트이며 통로 blocking이 아님. 논문 본문·초록은 읽지 못함 | 기존 방식과 메타휴리스틱(같은 입력인지 불명) | [secondary: 컬리 뉴스룸 보도자료] |
| Bhattathiri et al. 2021, Li & Kuhl 2025 | 다른 에이전트가 발급받은 작업 → 학습된 예측 → 경로/배정 | AMR, 사람 피커 아님 | 단순 규칙 (Li & Kuhl) / 초록에 없음 | [abstract only] |

**교차 확인(pass 3).** Boysen & de Koster 2024(EJOR 50년 리뷰, [doi](https://doi.org/10.1016/j.ejor.2024.03.026))는 피커 간 blocking을 "기본 피커 경로 문제의 확장"으로 Schrotenboer et al. 2017 한 편만 인용하고, 배치 쪽 혼잡 회피는 Hong et al. 2012 한 편만 인용한다 [abstract only] (검색 발췌 문장). 미래 연구 과제에서는 AMR 혼잡만 따로 말한다. 이 리뷰의 인용 범위 안에서도 사람 피커의 학습 기반 혼잡 연구는 보이지 않는다. 이것은 부재의 간접 증거일 뿐이다.

**정리.** (i) 학습된 혼잡 예측기가 계획 경로를 입력으로 받는 구조는 로봇 쪽에 있다. (ii) 학습된 시간 예측기가 수동 창고의 배치 결정에 들어가는 구조는 Bayram, Gabellini에 있다. (iii) 분석적 투영은 로봇 쪽(Street, Liu, Barnhart)과 사람 피커 쪽(Schrotenboer, Hahn & Scholz)에 있다. **세 가지를 같은 관측으로 나란히 놓고 비교한 사람 피커 연구는 찾지 못했다.** 따라서 "아무도 학습 정책을 쓰지 않았다"는 문구는 지지할 수 없고, "사람 피커의 좁은 통로 blocking을 대상으로 학습 예측기·규칙·분석 모형을 같은 정보로 비교한 연구는 찾지 못했다"는 문구는 지지된다.

### Claim 2. "정보 수준을 바꾸면서 알고리즘을 고정한 사람 피커 연구는 없다."

**판정: 아직 서 있다. 근거 강도 weak–moderate** (부재 주장이고, 위치 정보 가치를 직접 다룬 논문의 탐색은 Q-026 하나와 pass 3다).

| 논문 | 가까운 점 | 다른 점 | mark |
|---|---|---|---|
| Ballestín et al. 2013 (지게차, RFID) | 같은 휴리스틱을 실시간 정보 있음/없음으로 비교 | 지게차 기사의 입고·출고 작업이며 피커 blocking이 아님. 정보 수준은 둘뿐 | [abstract only] |
| Chen et al. 2016 | 실내 위치 정보 공유를 가정한 조정 규칙 | 정보 수준을 바꾼 비교가 아니라 조정 규칙 비교 | [abstract only] |
| Giannikas et al. 2017 | "interventionist"(피커 위치와 관계없이 pick list 갱신) 정의 | 정보 수준이 아니라 개입 가능 여부 | [abstract only] (문헌 절 발췌) |
| Chen, Xu, He, Chen 2025, POM, [doi](https://doi.org/10.1177/10591478231226015) | 사람 작업자에게 주는 혼잡 정보를 **설계**한다(information design). 정보가 없을 때와 있을 때 혼잡이 어떻게 달라지는지 분석 | 분석적 라우팅 게임 모형 + 수치 예시, AMR과 사람이 섞인 cobotic 시스템. 좁은 통로 시뮬레이션이나 경로 알고리즘 고정 비교가 아님 | [abstract only] |
| Sangani & Nof 2026, IJAMT, [doi](https://doi.org/10.1007/s00170-026-19118-x) | 순환 투어(실시간 정보 없음), 최근접 규칙(실시간 상태로 후보만 거름), 동기화 규칙을 비교 | 구역 기반 AMR–피커 handover. 통로 blocking 없음. 정보 수준 변경이 아니라 규칙 비교 | [abstract only] (초록 + 방법 발췌) |
| Kansith et al. 2024 | "visibility" 대 "invisibility" 시나리오 | 실험실 2명, 5분 걷기. 증거로 쓰지 않는다 | [abstract only] |

**정리.** 사람 작업자에게 주는 정보를 다룬 이론 연구(Chen et al. 2025)는 있지만, 경로 알고리즘을 고정하고 위치 정보 수준만 바꿔 처리량 변화를 시뮬레이션이나 실데이터로 잰 사람 피커 연구는 찾지 못했다. 정보 수준이 결과에 미치는 효과를 같은 알고리즘으로 측정한 사람 피커 연구는 찾지 못했다. 계획 연구의 study 1이 L1만 다루므로 이 주장은 study 1이 아니라 이후 연구(L0, L2, L3)의 몫이다. Part C에 같은 내용이 있다.

## 6. Q5. 피커와 지게차(차량)의 혼합 교통

| 논문 | 무엇을 | 숫자 | 한계 | mark |
|---|---|---|---|---|
| Bock, Boysen, Braken, Kroll 2024, IISE Trans., [doi](https://doi.org/10.1080/24725854.2024.2434922) | 지게차·카트·AGV가 있는 창고에서 안전 규칙(U턴 금지, 일방통행, cross-pick 금지)의 비용 | 최적 경로 길이가 3~139% 늘어남. 통로 간 일방통행 +2.9%, picking 통로 U턴 금지 ≥ +23.8%, picking 통로 일방통행 ≥ +33.8%, cross-pick 금지 ≥ +71.8% (평균 경로 증가, 표 6) | 규칙의 정적 비용이고 동적 blocking이 아님 | [abstract only] (초록 + 표 6 문장) |
| Clausen et al. 2013, [PDF](https://www.informs-sim.org/wsc13papers/includes/files/303.pdf) | 좁은 통로 지게차끼리의 blocking, 보관 규칙 | 통로를 번갈아 쓰면 blocking 시간 57%/64% 감소(비적재/적재) | 지게차끼리, 사람 피커 없음 | [full text read] (본문 결과 문장, 로컬 PDF) |
| Street, Jujjavarapu, Chen, Paul, Hawes 2024, [doi](https://doi.org/10.1007/978-3-031-44851-5_30) | 사람 + AGV 하이브리드, 혼잡 모형별 처리량 | 수동 대비 처리량 증가가 AGV 10대, 혼잡 없음에서 105%, 가장 심한 혼잡 모형에서 3%. AGV 30대 237% → 17% (표 1) | AGV와 사람, 지게차 아님 | [abstract only] (표 1 발췌) |
| Rybickova et al. 2026, [doi](https://doi.org/10.24818/ea/2026/71/273) | 지게차·팔레트 트럭의 인접 위치 blocking | −11.53% (slotting) | 넓은 통로 | [abstract only] |
| Polten & Emde 2020, Omega, [doi](https://doi.org/10.1016/j.omega.2020.102204) | 매우 좁은 통로의 AGV | — | 수동 피커 아님 | [abstract only] (제목·초록 수준) |
| Koreis & Klumpp 2026, IJPE | 같은 통로에서 피커, 수동·자율 산업용 트럭, AGV가 함께 움직이는 실제 DC(통로 3.85 m, 넓음) | 피커 간 blocking이 pick 시간을 6.0~9.4% 늘림. AGV 보조 피커는 blocking 영향이 3.4% 작음 (모형 2·3) | 지게차 때문에 생긴 지연이 아니라 피커 간 blocking의 크기이고, 통로가 넓다 | [full text read] (일부 절) |

**정리.** 좁은 양방향 통로에서 피커와 지게차의 상호 방해를 정량화한 연구는 찾지 못했다. 안전 규칙의 정적 비용(Bock et al.)과 AGV 혼잡(Street et al. 2024)은 있다. **근거 강도 weak.** pass 3에서 용어를 바꿔 다시 찾는다.

## 7. Q6. "한 번 정하고 바꾸지 않는" 결정의 이름

- 표준 이름은 찾지 못했다. 다음 세 가지로 불린다.
  1. **static (off-line) 대 dynamic (on-line)**: 주문 정보가 언제 알려지는가를 가리키며 경로 고정과는 다른 축이다 (Henn, Koch, Wäscher, FEMM 2011/01, [PDF](https://fww.ovgu.de/fww_media/femm/femm_2011/2011_01.pdf)): "With respect to the availability of information concerning customer orders, order batching can be distinguished into static (off-line) batching and dynamic (on-line) batching" [full text read] (§1 정의 문장, 로컬 PDF).
  2. **non-interventionist 대 interventionist**: Giannikas, Lu, Robertson, McFarlane 2017, IJPE 문헌 절: "once a batch is formed and routed, the resulting pick list is passed to a picker ... almost all existing dynamic strategies prohibit pick lists from being modified once a pick cycle has started". 예외가 interventionist 전략(정의 1) [abstract only] (문헌 절 발췌, pass 2에서 원문 확인).
  3. **"batches cannot be interrupted"**: Vanheusden et al. 2022, IJPR §4.3.5: "Once orders are batched, these batches cannot be interrupted ... an interventionist policy even allows newly arriving orders to be added to batches that are picked at the moment" [abstract only] (§4.3.5 발췌).
- **인정된 설정인가: 예.** 위 문장들은 이것이 "거의 모든 연구가 택하는 기본 가정"이라고 말한다. 새 용어를 만들 필요는 없고, 논문에서는 "non-interventionist dispatch (pick list fixed once released)"처럼 위 용어를 인용해 정의하면 된다.

**근거 강도: moderate.**

## 8. 한계

- **부재 주장.** Q3, Q4는 "찾지 못했다"이다. 탐색한 데이터베이스는 Exa 검색, OpenAlex, 해당 논문들의 참고문헌이다. Web of Science, Scopus 직접 검색과 Google Scholar는 쓰지 않았다.
- **읽지 못한 원문.** Bayram 2022(INFORMS 403), Dauod 2018(ScienceDirect 403), Gabellini 2024(403), Vanheusden 2022(503), Torrealba-Gonzalez 2024(HAL 페이지만 응답), Yu & Wolf 2023(공개 본문 못 찾음). [abstract only] 행의 숫자는 초록에 적힌 숫자이고 표로 확인하지 못했다.
- **미해결 숫자.** Koreis & Klumpp 2026의 2.1%(3.4%는 exp(−0.035)−1로 풀렸다), Dauod 2018의 본문 10.52%(표에서는 10.37%).
- 다운로드·재확인 결과는 `03-review-log.md` §4에 있다.
