# Part A. 분야 오리엔테이션 (AI·컴퓨터 비전 배경 독자용)

작성일 2026-12-15. 이 문서는 창고 order picking 연구가 어떤 분야이고 어디에 논문이 실리는지를 설명한다. 사실에는 출처 링크와 표시를 붙였고, 내 판단은 **[의견: 근거 …]** 로 따로 표시했다. 표시의 뜻은 `02-evidence-review.md` §0과 같다. 영어 용어는 처음 나올 때 한국어 뜻을 붙였다.

## 1. 분야 지도

### 1.1 누가 이 문제를 다루나

창고 안에서 사람이 선반을 돌아다니며 상품을 모으는 일을 **order picking(주문 피킹)**, 그중 사람이 상품 쪽으로 가는 방식을 **picker-to-parts**(피커가 부품 쪽으로 이동)라고 한다. 이 문제는 여러 분야가 서로 다른 이름으로 다룬다. 한 분야에 속한 논문이 아니라 겹치는 분야의 논문 묶음이다.

| 분야 | 이 문제를 보는 방식 | 전형적 방법 | 대표 학술지·학회 (이 문서에서 확인한 것) |
|---|---|---|---|
| **OR / OM** (operations research 경영과학 / operations management 운영관리) | 최적화 문제로 본다. 목적함수와 제약을 정의하고 알고리즘의 성능(최적 해와의 차이, 계산 시간)을 말한다. | 정수계획, 동적계획, 휴리스틱, 메타휴리스틱, 대기행렬 모형 | EJOR, Operations Research, Management Science, POM, MSOM, OR Spectrum, Computers & Operations Research |
| **IE** (industrial engineering 산업공학) | 현장 시스템의 설계·운영 개선. 시뮬레이션으로 정책을 비교하는 논문이 많다. | 이산사건 시뮬레이션, 실험계획, 사례 연구 | IISE Transactions, Computers & Industrial Engineering, IJPR, IJPE, FSMJ |
| **logistics / SCM** (물류 / 공급망관리) | 창고를 공급망의 한 노드로 본다. 현장 적용과 비용·서비스 수준을 강조한다. | 사례 연구, 설문, 시뮬레이션 | IJPE, Transportation Research Part E, Logistics Research, Korea Logistics Review(한국물류학회지) |
| **transportation science** (수송과학) | 경로 문제(routing)의 방법론을 창고 안 이동에 적용한다. | 차량 경로 문제 계열 알고리즘 | Transportation Science, TR-E |
| **robotics / MAPF** (multi-agent path finding 다중 에이전트 경로 계획) | 로봇 군집의 경로와 충돌·정체를 다룬다. 사람 피커는 대개 모형에 없다. | 우선순위 계획, 탐색 기반 계획, 최근에는 학습 | ICAPS, AAMAS, ICRA, IROS, RA-L |
| **ML / AI** | 동적 의사결정이나 예측에 강화학습·신경망을 쓴다. | DRL, GNN, 지도학습 예측기 | NeurIPS D&B, ICLR, ACML, 그리고 OR·IE 학술지의 ML 논문 |

**ML이 들어오는 자리.** (1) 배치(batching)·순서 결정을 DRL로 푼다(Cals 2021, Begnardi 2023, Mahmoudinazlou 2025). (2) 배치 처리 시간처럼 최적화 안에 들어가는 양을 지도학습으로 예측한다(Bayram 2022, Gabellini 2024). (3) 로봇의 혼잡을 계획 경로에서 예측한다(Yu & Wolf 2023, Asadi 2025). 세 가지의 비교 설정은 `02-evidence-review.md` §4에 있다.

### 1.2 어휘 (AI 독자가 처음 막히는 말)

| 용어 | 뜻 |
|---|---|
| picker-to-parts | 사람이 선반 쪽으로 걸어가 집는 방식. 반대는 goods-to-person(상품이 사람에게 옴, 로봇 셔틀 등). |
| batching (주문 묶음) | 여러 주문을 한 번의 이동(tour)에 묶는 결정. |
| routing (경로) | 한 tour에서 pick 위치를 방문하는 순서. 사실상 TSP(외판원 문제)의 창고 버전이고, S-shape, return, largest-gap은 대표적인 규칙형 경로 정책이다. |
| sequencing (순서) | 배치를 어떤 순서로 내보낼지. |
| slotting / storage assignment (보관 배정) | 상품을 어느 위치에 둘지. random, class-based(ABC) 등. |
| pick density | 통로 구간당 pick이 있을 확률. 혼잡의 크기를 가르는 핵심 변수. |
| picker blocking / congestion | 피커끼리 서로를 막아 기다리는 일. in-the-aisle blocking(좁은 통로에서 추월 불가)과 pick-column blocking(같은 pick 위치에서 겹침)로 나눈다. |
| throughput | 단위 시간당 처리한 주문 라인 수. 이 연구의 지표는 lines per picker shift-hour. |
| static / offline vs. dynamic / online | 주문 정보가 미리 알려져 있는가의 구분. 경로를 고정하는가와는 별개의 축이다(`02` Q6). |

## 2. 학술지와 학회: 순위 근거와 맞는 곳

### 2.1 학술지

값의 출처와 연도.
- **AJG 2024, FT50, UTD24, Scopus 분위(Q)와 CiteScore**: journalindexes.com의 정리본(데이터셋 2026-11-02)이다. Chartered ABS 공식 표(charteredabs.org)는 대화형이라 직접 읽지 못했다. 같은 AJG 값을 journalranking.org의 사본에서도 확인했다 (EJOR 4, POM 4, MS 4*, OR 4*, TS 3, TR-E 3, IJPR 3, IJPE 3, Omega 3, OR Spectrum 3, MSOM 3) [secondary: aggregator copies of the Chartered ABS guide].
- **SJR 2024, JCR 영향력 지수 2024**: ANID 칠레 정보 포털(dataciencia.anid.gob.cl)이 Clarivate와 Scopus 값을 옮긴 사본이다. TR-E는 부산대 학술지 페이지의 JCR 2024와 SCImago 페이지(SJR 2025 2.332, 2024 2.513)로 교차 확인했다. SCImago는 직접 접속이 Cloudflare 403이어서 Exa를 통해 읽었다.
- EJOR 편집 보고서(EURO, 2026)는 2025 JIF로 TR-E 9.3, IJPR 8.7을 적는다 [full text read: 보고서 표의 일부]. 아래 표의 JCR 2024와 연도가 다르다.

| 학술지 | AJG 2024 | FT50 / UTD24 | Scopus 분위 / CiteScore | SJR 2024 | JCR IF 2024 | 비고 |
|---|---|---|---|---|---|---|
| Management Science | 4* | 예 / 예 | Q1 / 11.8 | 5.72 | 4.9 | |
| Operations Research | 4* | 예 / 예 | Q2 / 6.4 | 2.557 | 2.6 | |
| European Journal of Operational Research (EJOR) | 4 | 아니오 / 아니오 | Q1 / 14.0 | 2.239 | 6.0 | 중앙값 제출→첫 결정 94~99일, 제출→채택 332일, 채택률 13% (EURO 2026 보고서) |
| Production and Operations Management | 4 | 예 / 예 | Q1 / 11.3 | n/a (2019: 2.843) | 5.1 | |
| Manufacturing & Service Operations Management | 3 | 예 / 예 | Q1 / 10.6 | n/a | n/a | |
| Transportation Science | 3 | 아니오 / 아니오 | Q1 / 10.0 | n/a | 4.8 | |
| Transportation Research Part E | 3 | 아니오 / 아니오 | Q1 | 2.513 | 8.8 | |
| Int. J. of Production Research (IJPR) | 3 | 아니오 / 아니오 | Q1 / 18.1 | 2.242 | 7.3 | |
| Int. J. of Production Economics (IJPE) | 3 | 아니오 / 아니오 | Q1 / 19.5 | n/a | 10.0 | |
| Omega | 3 | 아니오 / 아니오 | Q1 / 13.7 | 2.308 | 7.2 | |
| Computers & Operations Research | 3 | 아니오 / 아니오 | Q1 / 9.2 | 1.605 | 4.3 | |
| IISE Transactions | 3 | 아니오 / 아니오 | Q2 / 5.4 | 0.851 | 2.3 | |
| OR Spectrum | 3 | 아니오 / 아니오 | Q2 / 4.1 | 0.894 | 1.9 | |
| Computers & Industrial Engineering (CAIE) | 2 | 아니오 / 아니오 | Q1 / 13.5 | 1.628 | 6.5 | |
| Flexible Services and Manufacturing Journal (FSMJ) | 1 | 아니오 / 아니오 | Q1 / 7.0 | 0.753 | 3.2 | |
| Logistics Research | AJG 표에서 찾지 못함 | — | Emerald CiteScore 2025 3.1 | 0.304 (Q3) | 없음 | |
| Robotics & Computer-Integrated Manufacturing | 찾지 않음 | — | — | 2.892 | 11.4 | RCIM에 DRL picking 논문이 실림(Wang 2025) |

[secondary: aggregator copies] (AJG, FT50, UTD24, Scopus) + [full text read: ANID/SCImago pages] (SJR, JCR). **해석할 때 주의.** (1) Scopus CiteScore, SJR 열의 연도는 서로 다를 수 있다(aggregator의 SJR 연도는 적혀 있지 않다). (2) IF는 분야 사이에서 비교되지 않는다. IJPE 10.0과 Operations Research 2.6의 차이는 인용 습관의 차이이고 품질의 차이가 아니다. OR 안에서는 AJG 등급과 SJR 분위가 더 안정된 신호다 **[의견: 근거 — 위 표에서 IF 순서가 AJG 순서와 뒤집힌다]**.

### 2.2 학회

| 학회 | 순위 근거 | 성격 |
|---|---|---|
| ICAPS | ICORE 2026 A*, CORE 2008~2023 내내 A*, ERA 2010 A [full text read: portal.core.edu.au/conf-ranks/919] | AI planning. 창고 로봇 MAPF 논문이 실린다. |
| AAAI, IJCAI, ICML, NeurIPS, ICLR | ICORE 2026 모두 A* [secondary: conferencelists.com, iitu.edu.kz 표] | AI/ML 일반 학회 |
| AAMAS | ICORE 2026 A, ERA A, Qualis A1 [secondary: conferencelists.com] | 다중 에이전트 |
| WSC (Winter Simulation Conference) | ICORE 2026 "National/Regional", ERA B, Qualis A1 [secondary: conferencelists.com]. 스스로를 "premier international forum ... system simulation"이라 한다. 모든 논문 peer review, 정식 논문 5~12쪽, ACM·IEEE 디지털 라이브러리 수록, 트랙 "Logistics, Supply Chain Management, Transportation"(주제 "Warehouse management", "Intralogistics") [full text read: INFORMS WSC 2026 페이지] | 시뮬레이션. 창고 picker blocking 논문이 가장 많이 실린 학회 중 하나다(Elbert 2015, Hong 2014, van Gils 2018, Bhattathiri 2021, Clausen 2013). |
| IFAC MIM, INCOM | IFAC 심사. MIM 정식 논문 초기 4~8쪽, 최종 4~6쪽, 20분 구두 발표, IFAC-PapersOnLine(Elsevier, 오픈 액세스) 수록. MIM 발표 논문 일부는 IJPR, ANOR 등에 확장 투고 초청. INCOM 2024는 제출 360편 중 218편 채택(60.5%) [full text read: MIM 2025 안내 페이지, INCOM 2024 전권 서문] | 제조·물류 제어 |
| IEEE CASE | ERA B, Qualis B1 [secondary: conferencelists.com] (ICORE 목록에는 못 찾음) | 자동화 |
| ICRA, IROS, RA-L | 순위는 찾지 않음 | 로봇. Yu & Wolf 2023(ICRA), Li, Ma, Yu 2025(RA-L)가 여기에 실림 |

**NeurIPS/ICML/ICLR에서의 창고 연구.** 로봇 창고 환경이 벤치마크로 쓰인다. RWARE(Papoudakis et al. 2021, NeurIPS Datasets & Benchmarks; MIT 라이선스로 코드 공개; 로봇이 선반을 작업대로 나르는 격자 환경, 에이전트 2~4개, 관측은 3×3) [abstract only] (검색 발췌로 본 논문 본문 문장). POGEMA(Skrynnik et al. 2025, ICLR)는 MAPF와 lifelong MAPF 학습·평가 도구로 "Warehouse" 지도 유형을 포함하며 RWARE는 절차 생성 시나리오를 지원하지 않는다고 평가한다 [abstract only] (검색 발췌로 본 논문 본문 문장). 사람 피커의 통로 blocking을 모형에 넣은 NeurIPS/ICML/ICLR 논문은 찾지 못했다.

### 2.3 가장 가까운 논문들은 어디에 실렸나

| 논문 | 실린 곳 | 유형 |
|---|---|---|
| Schrotenboer et al. 2017 | IJPR (AJG 3, Q1) | OR/IE 학술지 |
| Hahn & Scholz 2017 | FEMM 워킹 페이퍼 (Magdeburg). 학술지 출판본은 확인하지 못했다 | 대학 워킹 페이퍼 |
| Elbert et al. 2015 | WSC | 시뮬레이션 학회 |
| Huber 2011 | KIT 박사논문, 연구 후속 Furmans, Huber, Wisser 2009 (Logistics Journal) | 학위논문 |
| van Gils et al. 2018 | WSC, HMS 2017 | 학회 |
| Hong, Johnson, Peters 2012 / 2016 | EJOR (AJG 4) / FSMJ | OR 학술지 |
| Dauod, Yilmaz, Yoon 2018 | Procedia Manufacturing(학회 연동 시리즈) | 학회 |
| Bayram et al. 2022 | INFORMS Journal on Optimization | OR 방법론 학술지 |
| Koreis & Klumpp 2026 | IJPE (AJG 3) | 실데이터 학술지 |
| Yu & Wolf 2023 / Asadi 2025 | ICRA / GECCO | 로봇·진화계산 학회 |
| Mahmoudinazlou 2025, Cals 2021, Begnardi 2023, Krnjaic 2024 | COR / arXiv / ACML / arXiv | ML이 섞인 OR 학술지 또는 AI 학회 |

**[의견: 근거 — 위 표]** 사람 피커 blocking 논문의 대부분은 OR·IE 학술지와 WSC에 있고, 학습 방법 논문은 AI 학회나 ML 성격이 강한 학술지에 있다. 두 집단이 거의 서로를 인용하지 않는 것으로 보인다(`03-review-log.md` pass 3에서 OpenAlex cited-by 목록 중 인용 수 순 상위 40편(2022~2027)을 훑은 결과, Schrotenboer 2017을 인용한 논문 가운데 학습 방법 논문으로 눈에 띈 것은 Mahmoudinazlou 2025와 Gabellini 2024였다. 전수 조사는 아니다). 이 계획 연구는 두 집단의 경계에 있다. 맞는 곳은 (a) IJPR, CAIE, COR, TR-E 같은 OR·IE 학술지, (b) WSC, (c) 학습 쪽을 강조하면 ML을 받아들이는 OR 계열 학술지다. 근거는 Bayram 2022를 인용한 논문이 INFORMS Journal on Computing과 TR-E(2025년 "Learning for routing" 리뷰)에 실려 있다는 것뿐이며, 이 학술지들이 이 연구를 받아줄지는 확인하지 못했다.

## 3. 고전과 서베이 (DOI로 존재와 서지를 확인함)

서지(제목, 저자, 학술지, 연도, DOI)는 OpenAlex의 DOI 조회로 확인했다. 아래 설명은 제목, 초록, 다른 논문이 그 논문을 설명한 문장에 근거하며, 본문 전체를 읽은 것은 아니다. 표시는 읽은 범위를 따른다.

| 논문 | 무엇을 세웠나 | 표시 |
|---|---|---|
| Ratliff & Rosenthal 1983, *Operations Research* 31(3), [doi](https://doi.org/10.1287/opre.31.3.507) | 직사각형 창고의 한 피커 경로가 TSP의 풀리는 특수 경우임을 보이고, 창고 그래프 구조를 이용한 효율적 알고리즘을 만들었다. 이후 모든 picker routing 논문의 출발점이다 (Mahmoudinazlou 2025가 같은 설명을 한다). | [abstract only] (+ [secondary: cited by Mahmoudinazlou 2025]) |
| Roodbergen & de Koster 2001, *IJPR* 39(9), [doi](https://doi.org/10.1080/00207540110028128) | 여러 cross aisle이 있는 창고의 경로 정책(휴리스틱과 최적 알고리즘)을 비교했다. | [abstract only] |
| de Koster, Le-Duc, Roodbergen 2007, *EJOR* 182(2), [doi](https://doi.org/10.1016/j.ejor.2006.07.009) (OpenAlex 인용 2,999) | order picking의 설계와 통제 문헌의 표준 리뷰다. 레이아웃, 보관, 배치, 경로, zoning을 한 틀로 정리했다. 이 문서의 다른 논문들(Elbert 2015 등)이 "가장 흔한 S-shape"의 근거로 인용한다. | [abstract only] (+ [secondary: cited by Elbert 2015]) |
| Gu, Goetschalckx, McGinnis 2007, *EJOR* 177(1), [doi](https://doi.org/10.1016/j.ejor.2006.02.025) | 창고 운영 전반(입고, 보관, 피킹, 출고)의 문헌 리뷰. 2010년 EJOR 203(3)에 설계와 성능 평가 리뷰가 따로 있다. | [abstract only] |
| Boysen, de Koster, Weidinger 2019, *EJOR* 277(2), [doi](https://doi.org/10.1016/j.ejor.2018.08.023) | e-commerce 시대 창고의 서베이. 작은 주문, 짧은 납기라는 변화가 문제를 어떻게 바꾸는지 정리했다. | [abstract only] |
| Boysen & de Koster 2024, *EJOR* (50년 리뷰), [doi](https://doi.org/10.1016/j.ejor.2024.03.026) | 창고 연구 50년을 OR 관점에서 정리했다. 피커 간 blocking은 기본 경로 문제의 확장으로 한 번, 배치 쪽 혼잡 회피는 Hong et al. 2012로 한 번 언급되고, 미래 과제에서는 AMR 혼잡이 따로 나온다. | [abstract only] (검색 발췌) |
| Masae, Glock, Grosse 2020, *IJPE* 224, [doi](https://doi.org/10.1016/j.ijpe.2019.107564) | picker routing 체계적 문헌 리뷰. | [abstract only] |
| van Gils et al. 2018, *EJOR* 267(1), [doi](https://doi.org/10.1016/j.ejor.2017.09.002) | 배치, 경로, 보관 등 여러 계획 문제를 함께 푸는 연구의 분류와 리뷰. 통합 계획 연구가 왜 늘었는지를 설명한다. | [abstract only] |
| Vanheusden, van Gils, Ramaekers 2022/23, *IJPR*, [doi](https://doi.org/10.1080/00207543.2022.2053223) | 현장 요인(blocking, 차량 제약 등)을 포함한 order picking 계획의 분류·리뷰. "한 번 묶은 배치는 중단하지 않는다"는 기본 가정을 문장으로 확인해 준다 (§4.3.5). | [abstract only] (§4.3.5 발췌) |
| Grosse, Glock, Jaber, Neumann 2015, *IJPR* 53(3), [doi](https://doi.org/10.1080/00207543.2014.919424); Grosse, Glock, Neumann 2017, *IJPR* 55(5), [doi](https://doi.org/10.1080/00207543.2016.1186296) | 사람 요인(피로, 학습, 개인 차이)을 order picking 계획 모형에 넣는 틀과 문헌 분석. | [abstract only] |
| De Lombaert, Braekers, de Koster 2022, *IJPR*, [doi](https://doi.org/10.1080/00207543.2022.2079437) | 사람 요인을 반영한 계획의 방법론 리뷰와 현장 의견 조사. | [abstract only] |
| Casella et al. 2023, *Production & Manufacturing Research*, [doi](https://doi.org/10.1080/21693277.2023.2191115) | 2007~2022년 order picking 동향 리뷰. | [abstract only] |
| Winkelhaus et al. 2022, *CAIE*, [doi](https://doi.org/10.1016/j.cie.2022.107981) | 수동 picking과 자율 picking을 함께 쓰는 hybrid 시스템의 시뮬레이션 모형. | [abstract only] |
| Lu, McFarlane, Giannikas, Zhang 2016, *EJOR*, [doi](https://doi.org/10.1016/j.ejor.2015.06.074) | 동적 order picking 알고리즘(들어오는 주문을 진행 중인 pick 사이클에 넣는 방식). | [abstract only] |
| Hong 2011, Texas A&M 박사논문 (OakTrust); 논문판 Hong, Johnson, Peters 2012, *EJOR* 221(3) | 피커 blocking을 고려한 배치 주문 피킹의 분석과 통제. | [abstract only] |
| Huber 2011, KIT 박사논문, [doi](https://doi.org/10.5445/ksp/1000024813) | 좁은 통로 수동 order picking의 처리량을 혼잡 포함해 해석적으로 계산하는 모형. 17,820개 실험으로 처리량 손실을 분석했다(`02` Q1-1). | [full text read] (ch. 6) |

**[의견: 근거 — 위 목록과 `02`]** 이 연구 질문에 대해 실제로 읽어야 하는 것은 Huber 2011(해석적 크기), Schrotenboer 2017과 Hahn & Scholz 2017(한 번 정하는 계획과 지연 모형), Elbert 2015와 van Gils 2018(시뮬레이션 설정과 현장 검증), 그리고 서베이로는 van Gils 2018, Vanheusden 2022, Boysen & de Koster 2024다.

## 4. 연구 문화

### 4.1 기여의 종류

- **알고리즘 논문**: 새 휴리스틱을 제시하고 기존 알고리즘이나 최적 해와 비교한다. 지표는 최적 해와의 차이와 계산 시간이다 (Schrotenboer 2017 §5.1: HGA를 CPLEX 최적 해와 비교, 18개 인스턴스 세트 각 100개 [full text read]).
- **해석 모형 논문**: 대기행렬로 처리량 식을 만들고 시뮬레이션으로 검증한다 (Huber 2011).
- **시뮬레이션 비교 논문**: 정책들을 같은 시뮬레이터에서 비교한다 (Elbert 2015, Bahrami 2017, Hong 2015).
- **현장·실데이터 논문**: 한 창고의 데이터로 효과를 잰다 (Koreis & Klumpp 2026, van Gils 2017).
- **서베이**: 분류와 연구 공백을 제시한다.

### 4.2 베이스라인 선택

[의견: 근거 — `02` 표 2, 표 3] OR 쪽 논문의 비교 대상은 문헌에 이름이 붙은 정책(S-shape, return, largest-gap, FCFS, 최적 해)이다. 새 방법이 이 규칙들보다 좋다는 것을 보이는 것이 기본 구조다. 강한 규칙을 저자가 직접 튜닝했는지는 대개 적지 않는다. ML 쪽 논문의 비교 대상은 저자가 만든 단순 휴리스틱이거나 예측이 없는 같은 알고리즘이다(Begnardi 2023: 저자가 만든 4개 휴리스틱, Asadi 2025: 혼잡 회피 없는 같은 플래너).

### 4.3 벤치마크 인스턴스와 데이터셋

- 배치 문제에는 공개된 표준 인스턴스가 있다. Henn & Wäscher 2012의 직사각형 창고(10통로, 통로당 90 위치) 인스턴스, Albareda-Sambola 2009 인스턴스(OPTSICOM 페이지에서 내려받기) [full text read: optsicom 페이지]. Valle, Beasley, da Cunha(ISCO 2016, EJOR 2017)의 배치+경로 인스턴스(8통로·16통로, 1,560 SKU; 주문 파일 O=5~5000)와 생성기 [full text read: 저자 페이지]. Cambazard 등의 Foodmart와 HappyChic 데이터셋 [full text read: 페이지].
- **이 모든 인스턴스는 한 명의 피커가 혼자 도는 경로·배치 문제용이다.** 피커 blocking을 모형에 넣은 공개 벤치마크는 찾지 못했다. 그래서 blocking 논문은 각자의 시뮬레이터와 매개변수로 실험하고, 서로의 숫자를 직접 비교하기 어렵다(`02` §2의 열 설명). [의견: 근거 — 위 검색 결과에서 blocking 인스턴스 공개 페이지가 하나도 안 나왔다]
- 로봇 쪽에는 RWARE(NeurIPS D&B 2021)와 POGEMA(ICLR 2025)가 있다.

### 4.4 코드 공개와 재현

[의견: 근거 — 이 리뷰에서 본 논문들] OR 학술지 논문은 코드를 공개하지 않는 경우가 많고, 인스턴스는 공개하는 경우가 있다. AI 학회의 환경 논문은 코드를 공개한다(RWARE는 MIT 라이선스, POGEMA는 소스 공개). Mahmoudinazlou 2025와 Krnjaic 2024는 arXiv에서 읽을 수 있고, Krnjaic은 TA-RWARE를 공개한다고 적는다 [full text read]. 내가 공개 여부를 논문마다 체계적으로 센 것은 아니다.

### 4.5 검증

본문을 읽은 논문의 검증 수준: Schrotenboer 2017은 시뮬레이션 인스턴스만, Hahn & Scholz 2017은 결정론적 시간의 시뮬레이션, Elbert 2015는 에이전트 기반 시뮬레이션, Huber 2011은 해석 모형을 시뮬레이션으로 검증, van Gils 2017은 실제 창고 데이터로 만든 시뮬레이션, Koreis 2026은 실제 pick 이벤트 데이터. 시뮬레이션만으로 검증된 논문이 대부분이고, 실제 창고에서 알고리즘을 시험한 논문은 읽은 범위에서 보지 못했다.

### 4.6 논문 구조, 분량, 심사 시간

- **WSC**: 정식 논문 5~12쪽 (WSC 2026 안내). **IFAC MIM**: 최종 4~6쪽. 학술지 분량은 확인한 공식 기준이 없다 [의견: 근거 — 읽은 학술지 논문들이 대체로 15쪽 이상].
- **EJOR 2022~2026 중앙값**: 제출→첫 결정 94~99일, 제출→채택 약 323~340일, 제출→최종 출판 약 397~483일, 채택률 13% (EURO 2026 EJOR 보고서, "Speed", "Manuscript Flow" 표) [full text read: 보고서의 표]. 다른 학술지(IJPR, TS, TR-E)의 심사 시간 숫자는 INFORMS의 TS 지표 페이지가 있다는 것까지만 확인했고, 숫자는 읽지 못했다.
- 전형적인 OR 논문 구조: 문제 정의 → 수리 모형 → 해법 → 인스턴스 → 계산 실험 → 민감도 분석 → 경영적 시사점(managerial insights) [의견: 근거 — Schrotenboer 2017, Hahn & Scholz 2017의 목차].

### 4.7 AI 학회와 OR 학술지의 차이, AI 배경 저자가 흔히 놓치는 것

모두 **[의견]** 이며 근거를 같이 적는다.

1. **기여의 정의가 다르다.** AI 학회는 새로운 방법이나 성능 향상을 기여로 본다. OR 학술지는 문제 설정이 현실에 맞는가, 그 설정에서 관리자에게 어떤 결론이 나오는가를 함께 본다. 근거: OR 논문들이 "managerial insights"를 따로 쓰고, ML 논문(Cals, Begnardi, Mahmoudinazlou)은 방법과 성능 숫자 중심이다.
2. **설정의 현실성(practical validity).** OR 심사자는 통로 폭, 추월 규칙, 우선 규칙 같은 가정을 묻는다. 근거: Elbert 2015는 우선 규칙(다음 pick까지 거리가 짧은 쪽 우선)을 명시하고 Huber는 세그먼트당 1명이라는 가정을 명시한다. 이 계획 연구의 1.47 m 양방향 통로와 지게차 2대 설정은 이 점에서 근거를 요구받을 것이다.
3. **베이스라인 튜닝.** 학습 방법이 "예측 없음"을 이기는 것은 약한 증거다. 강한 규칙을 공정하게 튜닝했는가를 심사자가 본다 [의견: 근거 — `02` §4에서 읽은 논문들이 대부분 단순 규칙과 비교했다].
4. **숫자의 정의.** 같은 "손실"이라도 기준이 다르다(`02` §2). 이 연구의 35%와 공개 4~10%를 비교하려면 먼저 정의를 맞춰야 한다.
5. **표현의 정확성.** Mahmoudinazlou 2025 본문은 "order throughput time을 420% 줄인다"고 쓰는데, 100%를 넘는 감소는 정의상 불가능하다. 숫자를 인용할 때 본문과 초록을 모두 확인해야 한다.
6. **개념어.** OR 쪽에서 "congestion"은 대기행렬 효과를, "blocking"은 추월 불가로 인한 대기를 가리키는 것이 보통이다. "policy"는 MDP의 정책이 아니라 규칙(routing policy)을 뜻하는 경우가 많다. "학습 정책"이라는 말은 OR 독자에게 정책(규칙)이 학습된다는 뜻으로 읽힌다.

## 5. 2020년 이후 방향

| 방향 | 근거 논문 | 표시 |
|---|---|---|
| 로봇과 사람이 섞인 fulfilment | Winkelhaus et al. 2022 CAIE (hybrid 시뮬레이션); Street et al. 2024 (사람+AGV 혼잡 시뮬레이터, 수동 대비 처리량 증가가 혼잡 모형에 따라 105%에서 3%로 줄어듦); Koreis & Klumpp 2026 (AGV 보조와 blocking); Boysen & de Koster 2024 (AMR 혼잡이 미래 과제); Sangani & Nof 2026 (AMR–피커 handover) | [abstract only], Koreis만 [full text read] |
| 배치·경로·순서의 통합 | van Gils et al. 2018; Torrealba-Gonzalez et al. 2024 (혼잡 포함 JOBPRP); Pan et al. 2025 (좁은 통로 동적 배치+경로, 혼잡 고려); Scholz et al. 2017 | [abstract only] |
| 사람 요인 | Grosse 2015·2017; De Lombaert 2022; Boysen & de Koster 2024(개인별 성과 데이터의 윤리·법적 한계를 경고); Gabellini 2024 (학습·피로) | [abstract only] |
| 학습 방법 | DRL batching(Cals 2021, Beeks et al. 2022 ICAPS, [doi](https://doi.org/10.1609/icaps.v32i1.19829)), DRL routing(Mahmoudinazlou 2025), GNN(Begnardi 2023), 예측기(Bayram 2022, Gabellini 2024, Kurly 2025), 로봇 혼잡 예측(Yu & Wolf 2023) | `02` 표 3 |
| digital twin | Ashrafian & Pedersen 2023 IFAC-PapersOnLine ([doi](https://doi.org/10.1016/j.ifacol.2023.10.808), 대형 자동 order picking 시스템의 digital twin 사례); Guerrazzi et al. 2024 FSMJ ([doi](https://doi.org/10.1007/s10696-024-09554-w), SBS/RS); Sipasseuth & Kuhl 2025 WSC ([link](https://doi.org/10.5555/3712729.3712992), pick-to-light 실험실 사례); Legato et al. 2025 *Simulation Modelling Practice and Theory* ([doi](https://doi.org/10.1016/j.simpat.2025.103246), 도매 DC 수동 order picking, 제목·주제만 봄) | [abstract only] |
| (digital twin, 2차) | Kauke, Galka, Fottner 2021, HICSS, [doi](https://doi.org/10.24251/hicss.2021.200) (order picking 운영 의사결정 지원); Bélanger, Pellerin, Lamouri 2023, Procedia CS 219, [doi](https://doi.org/10.1016/j.procs.2023.01.302) (창고 digital twin 문헌 리뷰) | [secondary: cited by Sipasseuth & Kuhl 2025, Legato et al. 2025] |

**학습 방법이 어떻게 받아들여지나.** [의견: 근거 — 아래 두 관찰] (1) OR 쪽 최신 리뷰(Boysen & de Koster 2024)가 읽은 발췌 안에서 학습 방법을 방법론 흐름으로 따로 다루지 않았다. (2) 학습 논문의 비교 대상이 대부분 단순 규칙이거나 예측 없음이다(`02` 표 3). 그래서 OR 쪽 독자는 "학습이 왜 규칙이나 해석 모형보다 나은가"를 같은 정보 조건에서 보이라고 요구할 가능성이 크다. 이 의견은 내가 읽은 범위에 한정된 것이며, OR 학계 전체의 평가가 아니다.

**digital twin이 이 연구와 맞닿는 점.** 위 논문들은 시뮬레이션을 실제 시스템 데이터와 연결해 정책을 시험하는 틀을 쓴다. 이 연구의 시뮬레이터가 실제 창고 데이터로 보정되어 있다면 digital twin의 틀로 설명할 수 있다 [의견: 근거 — Guerrazzi 2024는 "built and validated based on real data from plant sensors and information systems"라고 쓴다].

## 6. 한국

| 번호 | 내용 | 출처 | 표시 |
|---|---|---|---|
| K1 | **한국물류학회지(Korea Logistics Review)**, ISSN 1598-0111, 한국물류학회(1991년 창립). KCI 등재(2006~), 연 6호, 한국어·영어, 누적 1,212편. 범위는 물류·유통 관리. 투고는 회원에 한정. | KCI 페이지 | [full text read] (페이지) |
| K2 | **로지스틱스연구(Korean Journal of Logistics)**, ISSN 1229-3539, 한국로지스틱스학회(1992년 창립). KCI 등재, 연 6호. | KCI 페이지 | [full text read] (페이지) |
| K3 | **한국경영과학회지**, ISSN 1225-1119, 한국경영과학회(KORMS). KCI 등재(2001~), 연 4호, 연 평균 29편, 한국어·영어. | KCI 페이지 | [full text read] (페이지) |
| K4 | **한국SCM학회지**에 order picking 연구가 있다. Jang & Choe 2009 (복도형 오더피킹시스템의 최적 경로, 국내 식품회사 지역 DC, WMS 경로 대비 이동 거리 24.3% 감소); Kim, Nguyen, Fibrianto, Kim, Hong (복수 포장대 좁은통로 피킹의 주문 묶음, 거리 4.19~13.38% 감소). | KCI/DBpia 초록 | [abstract only] |
| K5 | **대한산업공학회(KIIE)** 춘계공동학술대회(2009, Jang & Choe)와 학술지 *Industrial Engineering & Management Systems(IEMS)*. Hong 2015가 IEMS에 실렸다. | 페이지 | [abstract only] |
| K6 | **홍순도(Soondo Hong), 부산대 산업공학과**: Hong, Johnson, Peters 2012 EJOR(피커 blocking을 고려한 좁은 통로 배치; Texas A&M 박사논문 2011), Hong 2015 IEMS, Hong, Johnson, Peters 2016 FSMJ(bucket brigade), Tran-Vo, Nguyen, Hong 2022 IFIP AICT, Lee, Lee, Hong 2022 IEEE Access. 피커 blocking 연구로 국제 학술지에 가장 많이 낸 한국 그룹이다. | KCI·부산대 연구자 페이지·RePEc | [abstract only] |
| K7 | **우종훈(Jong Hun Woo), 서울대학교**: Cho, Kwak, Oh, Woo 2025 (APMS/IFIP AICT) "Graph attention network based DRL for dynamic human order picking". 내용은 읽지 못했다. | Springer 페이지 | [abstract only] (제목·저자·참고문헌) |
| K8 | **컬리(Kurly) AX센터**: Wang et al. 2025 CAIE "Data-driven order batching policy: Focusing on the fulfillment center of Kurly" (학습된 박스 수 예측 + 배치). 기업 연구진이 직접 쓴 SCI급 학술지 논문이다. | Elsevier 페이지, 컬리 뉴스룸(2026-01-08) | [abstract only] + [secondary: 보도자료] |
| K9 | OpenAlex에서 order picking 질의에 한국 소속 저자가 있는 논문은 19편이었다(Kim J.W. 보관 위치 배정 IEEE Access 2020·Applied Sciences 2021, Jeon H.W. 지게차 에너지 Sustainability 2023, Kim T.Y. 창고 노동 효율 IJPDLM 2018 등). OpenAlex의 관련도 정렬은 완전한 목록이 아니므로 "작다"는 추정만 할 수 있다. | OpenAlex 조회 | [abstract only] |

확인하지 못한 것: 한국경영과학회와 대한산업공학회의 학술대회 이름과 일정, 한국물류과학기술학회, 연구비 사업.

**[의견: 근거 — K1~K9]** 국내 학술지(KCI)에는 창고 경로·배치 연구가 있고(K4), 국제 학술지에 피커 blocking 연구를 낸 한국 그룹은 내가 찾은 범위에서 홍순도 그룹(K6)이 가장 두드러진다. 그 밖의 국내 그룹의 출판량은 OpenAlex 19편이라는 작은 숫자 이상으로는 확인하지 못했다. 국내 학회에 먼저 발표하는 경우 영문 학술지의 중복 게재 규정을 확인해야 한다(규정 자체는 확인하지 않았다).
