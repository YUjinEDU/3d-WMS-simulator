# 수동 피킹 물류센터 시뮬레이터: 실제 운영 프로세스 조사 보고서

작성일: 2026-12-14 / 대상: 신발(shoe box) 물류센터, picker-to-goods, 4단 랙(1-2단 picking, 3-4단 reserve), 통로 1.47 m, picker 3-8명

## 0. 읽는 법: 근거 등급

| 등급 | 의미 |
|---|---|
| **A** | 이번 조사에서 논문 원문(PDF 텍스트)을 직접 읽고 확인한 수치 |
| **B** | 업계 기사/벤더 문서 페이지를 가져와 읽었거나, 검색 스니펫으로만 확인한 수치. **well-sourced 아님**, 벤더 주장 또는 모델 산출물 포함 |
| **C** | 출처를 찾지 못한 경험칙(rule of thumb) 또는 아래 산식으로 도출한 값. 시뮬레이터 기본값 후보일 뿐 |

솔직한 한계 3가지.
1. WERC DC Measures 원본(유료), Manhattan/Blue Yonder 공개 문서, Frazelle/Tompkins 교재 본문은 확보하지 못했다. WMS 문서는 Oracle, Infor, SAP, Microsoft 것을 인용했다.
2. 카트 주차, 통로 양보, 패킹 인원비, 스트레치랩 시간, 교대/휴식, 예외 보고 채널, 한국 택배사 마감시간은 신뢰할 만한 공개 자료를 못 찾았다. 해당 칸은 C로 표시하고 가능하면 산식을 적었다.
3. 대부분의 수치가 서구 사례다. 한국 택배 마감은 계약서/택배사 가이드로 교체해야 한다.

---

## 1. Inbound (입고)

**실제 흐름.** 트럭이 예약 시간대에 도착 -> yard/gate 대기 -> dock door 배정 -> 하차 -> 검수 -> 라벨/LPN 부착 -> staging -> directed put-away -> 위치 스캔 확인. 현실에서는 예약이 지켜지지 않고, 도어 수와 하차 인력이 병목이 된다.

| 파라미터 | 값/범위 | 등급 | 출처 |
|---|---|---|---|
| 캐리어 무료 대기(free time) | 약 2시간, 초과 시 detention $50-100/h | B | Opendock/DAT 계열 벤더 글 |
| 도어 체류(dwell) 목표 | 평균 <60분 (best-in-class 지향치) | B | 벤더 KPI 글 (도어 회전율) |
| 라이브 언로드(live load) 통상 | 약 2시간 | B | DAT |
| 팔레타이즈 컨테이너 하차 | 2인+지게차, 18-30 pallet/h; 컨테이너 1대 30-45분 | B | Racklify, Container News |
| 바닥 적재(floor-loaded) 40ft | 2인 1-2시간(분류/staging 포함). 혼적/이형 박스는 더 느림 | B | Container News |
| 바닥 적재 수작업 카톤 | 50-300 carton/h (폭 넓음, 벤더 주장) | B (낮은 신뢰) | Pickle Robot 장비 리포트 |
| 입고 후 put-away까지(dock-to-stock) | best-in-class 약 2-3.5시간; 3PL 중앙값 12-13시간이라는 주장도 있음 | B (출처 간 불일치) | Yale/WERC 인포그래픽, 3PLCenter |
| put-away 속도 상한 | 32 pallet/man-hour (약 1.9분/pallet, 이상적 상한) | B | Cisco-Eagle 스니펫 |
| 3-4단 narrow aisle put-away 현실 사이클 | 4-8분/pallet (이동+승강+RF 확인) | C | 위 상한에 현실 마찰을 더한 추정 |
| ASN 있는 입고 vs blind | ASN: 수량 대조만, blind: 전수 카운트 후 PO 매칭. 불일치율 벤더 통계는 못 찾음 | C | 아래 시뮬 권고 참조 |
| 검수 샘플링 | ANSI/ASQ Z1.4 또는 ISO 2859-1 AQL 방식. 신규/문제 공급사는 강화 검사, 우수 공급사는 완화 | B | Microsoft Learn, Oracle 문서 |

**Directed put-away의 실제.** WMS가 put-away 유형, location size type, 순번으로 후보 위치를 제안하고 용량을 확인한다. 작업자는 같은 zone 내 다른 위치로 override할 수 있고, 용량 초과면 "Insufficient Capacity" 오류가 난다. 위치 확인은 전체 바코드 대신 check digit(위치 라벨의 1-3자)을 입력/스캔하는 방식이 흔하다 (Oracle WMS Cloud, Infor WMS, ShipHawk 문서, B). Honeywell은 user-directed가 정확도/생산성 모두 불리하다고 서술한다 (B).

**시뮬레이터 권고 (C).**
- 신발 입고는 SKU(스타일-색상-사이즈) 기준 case pack(예: 6/12켤레 한 박스)이 일반적. 카톤 수 불일치, 사이즈 혼입, 파손 박스를 확률 이벤트로 넣는다. 시작값: ASN 대비 수량 불일치 카톤 2-5%, 라벨 불량/스캔 실패 1-3%, 외포장 파손 0.5-2% (모두 C).
- 도착 지연 분포: 예약 대비 -30~+90분, 무료 대기 초과가 가끔 발생, 한 대는 20-40% 확률로 지연 (C).
- put-away는 "시스템 제안 위치가 막혔을 때 작업자가 근처 위치로 override" 이벤트를 포함한다. 후에 위치 정확도 오류의 원천이 된다.
- staging 체류: 입고 영수증과 put-away 사이 1-4시간 (peak 시 하루 넘기기도), best-in-class 목표 대비 현실은 더 길다.

---

## 2. Replenishment (보충)

| 파라미터 | 값/범위 | 등급 | 출처 |
|---|---|---|---|
| min/max 트리거 | 위치 수량이 min 이하 -> WMS가 max까지 보충 task 생성. 예: 7 case flow lane, 2개 남으면 5 case 이동 | B | MMH "Replenishment 101" |
| 목표 보충 빈도 | 위치당 주 1-2회가 목표, 소량 일일 다회는 비효율 신호 | B | MMH |
| pick face 여유 슬롯 | 슬롯 유형별 10-15% 공실 유지, 용량 85% 초과 시 생산성 저하 | B | MMH |
| Demand(wave) 보충 | wave 생성/pick release 시점에 forward 부족하면 보충 task 자동 생성 | B | Oracle WMS Cloud, Microsoft D365 문서 |
| 보충 인력 | 지게차/reach truck 보충 담당 분리가 원칙. 피커가 보충을 겸하면 피킹이 멈춤. 한산할 때만 cross-trained picker 사용 | B | MMH |
| 빈 pick face 발생 시 | orders 보류(dropped) 또는 피커가 빈 위치에 도착. MMH는 min/max 설정 실패 신호로 봄 | B | MMH, Starshipit 문서 |

**현실 마찰 (C 추정).** 3-4단 reserve를 같은 1.47 m 통로의 narrow-aisle truck이 서비스하므로 truck이 통로에서 작업할 때 보행 피커는 그 통로에 진입할 수 없다. 공개 규정은 "시간/공간 분리 권고"뿐이다 (Cisco-Eagle, OSHA에 formal lockout 규정 없음, B). 따라서 보충은 (a) 교대 시작 전/점심시간에 몰아서, (b) pick wave 사이에, (c) 긴급(빈 face)일 때 피커를 비키게 하고 인터럽트하는 방식으로 일어난다. 시뮬에서는 "통로 배타 점유(aisle lock)" 규칙이 핵심 현실 요소다.

**시뮬 권고.** 보충 트리거 3종: min/max(일반), wave-time demand(release 시 부족 계산), 긴급(피커가 0 재고 확인 후 호출). 긴급은 supervisor/리더에게 무전 -> reach truck 호출 -> 5-15분 대기 -> 그 사이 피커는 line을 short 처리하거나 다음 위치로 이동 (C). 보충 task는 put-away와 interleaving해서 reach truck 한 대가 둘 다 담당하는 경우가 많다 (C).

---

## 3. Order release와 waving

| 파라미터 | 값/범위 | 등급 | 출처 |
|---|---|---|---|
| pick wave 크기 | 45분-2시간 분량의 작업 | B | Logistics Viewpoints 2010 |
| 하루 wave 수 | 3-6개, carrier cutoff 기준 | B | Fulfil.io(벤더) |
| cutoff 예시 | 14:00 ground cutoff -> 09:00 wave release, 16:00 overflow wave | B (예시일 뿐) | Fulfil.io |
| routing wave -> pick wave -> pack wave | routing wave가 먼저 carrier/dock/pickup time을 정하고, pack wave는 컨베이어/분류 용량에 맞춰 분할 | B | Logistics Viewpoints |
| wave vs waveless | wave는 완료가 wave 끝에 몰림, waveless는 연속. waveless는 자동화/WES 환경에서 유리, 보충이 약점 | B | Wikipedia, MMH "catch in going waveless" |
| batch/cluster 생산성 | 벤더 주장 50-100%(voice batch vs discrete), 27%(MedTech cluster 사례), 57%(2023 Logistics 사례 최적화 모델) | B (벤더/사례, 조건 의존) | TGW, Optioryx, Logistics 2023 |
| SAP EWM 구조 | wave 릴리스 -> warehouse task -> warehouse order(작업자에게 묶음 배정) 규칙(sort, filter, limit), pick HU 자동/수동 생성 | B | SAP Help |

**지시 전달 방식.** paper list는 오류 약 1/300 pick(London Drugs 사례, B), RF/PDA는 중간, voice는 "as low as 1/3,000" (같은 사례, 다른 스니펫은 1/1,000), pick-to-light는 150-200 PPH 벤더 주장 (B). 이 기사에서 RF/PDA 스캔 방식의 직접 오류율은 확인하지 못했다.

**Supervisor 역할 (C, 일반 관행).** 오전에 주문 풀/cutoff별 remaining 확인 -> wave 수동 릴리스 또는 승인 -> 우선순위 주문(rush) 승격 -> 인력 재배치 -> 마감 30-60분 전 backlog 확인 후 "마감 주문 우선" 지시. waveless라도 중요한 건 supervisor가 release 속도를 조절하는 것이다.

**시뮬 권고.** 시작 모델은 wave 3-4개/일(예: 08:30, 11:00, 13:30, 15:30)로 하고, "주문이 늦게 도착해 wave가 비정상으로 나뉘는" 경우, 긴급 주문의 wave 중간 삽입, 그리고 wave 말미의 tail(마지막 몇 명이 남은 pick을 처리하는 구간)을 포함한다 (C).

---

## 4. 현실의 피킹 행동

### 4.1 시간 구성 (well-sourced)
Tompkins et al. (2003)을 인용한 de Koster, Le-Duc, Roodbergen (2007, EJOR 182(2)) Fig. 4: **travel 50%, search 20%, pick 15%, setup 10%, other 5%** (A). order picking은 창고 운영비의 "as much as 55%" (A). Batt & Gallino (2018, Management Science)는 55-65%로 인용 (A). 다른 자료는 travel 55-65%를 주장하나 출처가 약하다 (B).

### 4.2 실측 앵커: Batt & Gallino (A)
여성 의류 e-commerce, 526명 피커, 단일 주문 피킹, 혼합 보관(chaotic storage) 빈, 카트 위 노트북으로 지시, 경로는 피커가 선택 (피킹 리스트는 빈 번호 오름차순 정렬, 피커가 오름/내림 선택, **이탈 관찰되지 않음**).
- pick 간격(이동+탐색+스캔+박스에 넣기): 5-95백분위 거리 20-192 ft(약 6-59 m)에서 **35-75초**. 거리 계수 0.21 s/ft(약 0.69 s/m) -> 유효 보행속도 약 **1.46 m/s**.
- bin 밀도 증가 시 pick time 최대 +16% (43 -> 50초). 즉 일반 pick은 **약 43-50초, 72-84 lines/h** 범위.
- 경험 2배마다 pick time **-4.2%**, 개선은 탐색에서 발생(이동은 불변). 90%의 피커가 기준 피커 대비 +-20% 이내.
- 신발은 SKU가 사이즈별로 분리돼 있어 이 연구의 "빈 안 탐색" 부담이 작을 수 있다. 사이즈 혼동 탐색은 별도 모델링이 필요하다.

### 4.3 lines/h 벤치마크 (검증용 목표치로 사용, 입력으로 쓰지 말 것)
| 출처 | 값 | 등급 |
|---|---|---|
| 벤더 KPI 가이드 | 숙련 60-85 lines/h, 신입 35-50 | B |
| Pallite(벤더) | e-com 수작업 80-120, fast fashion 90-140, 부피 큰 품목 40-80 | B |
| Cleverence(**모델 산출물**, 낙관적 상한) | 0-30 m 경로 160-220, 60-120 m 100-150, 120-200 m 70-110, >200 m 50-90. 가정: 카트 1.2 m/s(혼잡 시 0.8-1.1), touch 4초, confirm 3초, 예외로 +10-20% | B (모델) |

시뮬 입력은 시간 구성요소(보행속도 1.0-1.4 m/s, touch 3-5초, scan/confirm 2-4초, 탐색 3-15초)로 넣고, 결과가 위 lines/h(60-120)에 들어오는지 확인한다.

### 4.4 통로 내 이동, 카트, 양보 (대부분 C)
공개 자료 부재. 아래는 설계 추정이다.
- 통로 1.47 m, 카트 폭 약 0.6-0.7 m(가정) -> 카트가 통로 안에 있으면 사람은 옆으로 지나갈 수 있지만 카트끼리는 사실상 못 지나간다(1.3 m + 여유 0.17 m). 피커는 카트를 **통로 입구(aisle end)에 두고** 박스를 손으로 1-3개 날라오거나, 통로 안에 세우고 한쪽에 붙인다.
- 판단 규칙 예: 연속 pick이 같은 통로에 <=5 m 이내면 카트를 따라 이동, 이보다 멀면 입구에 주차(C).
- 양쪽 면 picking: 한 통로 양쪽 랙에서 pick하므로 카트 한쪽 정차, 왕복 횡단이 잦다.
- 혼잡 연구(Gue, Meller, Skufca 2006)는 blocking이 pick density에 대해 **오목(concave)** 임을 보였다: 밀도가 낮으면 멈추는 사람이 적고, 매우 높으면 모두 동시에 멈춰 blocking이 줄어든다 (B, 스니펫). 정량 % 는 확보하지 못했다. Parikh & Meller는 narrow aisle이 blocking이 크다고 보고 (B). 따라서 blocking 비율은 하드코딩하지 말고 물리 규칙(통로 점유, 추월 불가)에서 emergent하게 나오게 한다.
- 경로 이탈: 최적경로는 피커에게 비합리적으로 보여 이탈이 생긴다 (de Koster 2007, Gademann & Van de Velde 인용, A). Leroy 외 (2025, C&IE): 약 300만 pick, 500명 이상 피커 데이터에서 순서 이탈 존재, 학위논문은 tour의 약 5%에서 이탈 (B, 스니펫). 업무량/혼잡/레이아웃이 이탈 확률에 영향. 시뮬 시작값: 계획 순서 이탈 확률 5% tour당 (C 보정).

### 4.5 오류율, 재고 정확도
| 항목 | 값 | 단위 주의 | 등급 |
|---|---|---|---|
| 오류율, paper | 약 1/300 pick (99.6-99.7%) | **pick당** | B (London Drugs, MMH) |
| 오류율, voice | 1/1,000 ~ 1/3,000 pick | pick당 | B (두 출처 상충) |
| 주문 피킹 정확도 중앙값/best | 99.3% / >=99.9% | **주문당** | B (Honeywell의 WERC 2018 요약, 스니펫) |
| 위치별 재고 정확도 best-in-class | >=99.2% | 위치당 | B (Yale 2024 인포그래픽, 스니펫) |
| 소매 매장 재고 기록 부정확 | 65% 기록 오류 | **소매 매장** 기록, DC 아님 | B (DeHoratius & Raman 2008, 스니펫) |
| 장기 목표 | cycle count 프로그램으로 98% 이상 유지 | - | B (TechTarget) |
| cycle count 주기 | A등급 월/ B 분기 / C 연 (관행) | - | C |

phantom stock(전산 재고는 있으나 실재 없음)은 일반적으로 개수 오류, 위치 혼입, 입고 override에서 생긴다. 시뮬에서는 pick 시 "위치에 재고 없음" 확률을 위치 정확도 98-99.5%에서 역산해 넣는다 (C).

---

## 5. Packing

| 파라미터 | 값 | 등급 | 출처 |
|---|---|---|---|
| 수작업 pack 기준선 | 47 orders/h, pack-to-light 후 56, 피크 142/h | B (벤더 사례) | ShipHero |
| 포럼 추정 | 경험자 쉬운 주문 20 orders/h; pick/pack 분리 시 60+/h는 2인 기준 | C (낮은 신뢰) | Amazon Seller forum |
| 단계 | 박스 스캔 verify -> 박스 선택(cartonise) -> dunnage -> 라벨 -> manifest/중량 확인 -> 봉함 | B | MMH pack station 기사, ShipHero |
| 주문당 시간 | 단순 주문 45-90초(47/h = 77초와 일치), 재포장/불량 확인 포함 2-3분 | 45-90초: B 환산, 2-3분: C | 위 |

**인원비 산식 (C, 도출).** packer 수 / picker 수 = (picker lines/h / 주문당 lines) / (packer orders/h). 예: 80 lines/h, 주문당 2 lines이면 picker당 40 orders/h; packer 30-47 orders/h이면 **picker 1명당 packer 0.9-1.3명**. 단일 pair 주문이면 더 높다. 반면 B2B 매장 보충(카톤당 6-12 boxes) 모델이면 pack 횟수가 줄어 **pack station 1개당 picker 2-3명**이 시작값. 사용자 DC가 e-com형인지 매장 보충형인지에 따라 반대 결론이 나오므로 주문 프로파일을 먼저 확정해야 한다. 3-8 pickers에 2-3 stations는 매장 보충형/배치 후 통합 포장 가정과 부합한다.

---

## 6. 포장 이후 (분류, 출고, 상차)

| 파라미터 | 값 | 등급 | 출처 |
|---|---|---|---|
| 53ft 트레일러 pallet | 직선 26, 돌려 적재 약 30. 직선이 더 빠름 | B | Packaging World, ShipStation |
| 지게차 상차 시간 | 팔레타이즈 30-60분 | B (한 가이드의 추정) | otrucking |
| live load 기사 대기 | 약 2시간 | B | DAT |
| 트레일러 staging 공간 | 약 60-70 ft (2열) | B | MMH "Sign, seal and deliver" |
| 상차 방식 | 지게차 한 대가 트레일러 한 대 전담(single-thread)이면 순서 혼동이 적고, 순서 불필요하면 복수 지게차가 병렬 | B | MMH |
| 분류 | carrier/서비스등급별 lane, 혼재 pallet은 wrap, 라벨 또는 BOL 부착 | B | MMH |
| pallet build/stretch wrap | pallet 1개 1-3분 (wrap 포함) | C (출처 없음) | - |
| 지각 주문(late order) | roll-over 다음 pickup, 긴급 pickup 요청, 분할 출고, supervisor 에스컬레이션 | C | 일반 관행 |

한국 택배 마감: CJ대한통운이 풀필먼트센터를 메가허브(곤지암)와 연계해 주문 마감을 늦춘 사례가 있다 (B). 일반 집하/상차 마감 시각은 공개 자료에서 확인하지 못했다. 계약된 택배사의 집하 마감을 입력값으로 받아야 한다.

**시뮬 권고.** 3개 shipping bay를 carrier별(예: 택배 A, 택배 B, 화물/직배송)로 고정하고, 각 bay에 pickup 시각(예: 15:00, 17:00, 18:30)을 부여한다. cutoff 직전 packing 병목, 마지막 pallet 미완성(부분 pallet 출발 vs 대기), 트럭 지각을 이벤트로 넣는다 (C).

---

## 7. 사람과 커뮤니케이션

| 항목 | 값/관행 | 등급 | 출처 |
|---|---|---|---|
| 노동기준 | 한국 근로기준법: 4시간 근무에 30분, 8시간에 1시간 휴게(법정). 일반적으로 오전/오후 10-15분 + 점심 | C (법령, 이번 조사에서 직접 확인 안 함) | - |
| 직접 노동 활용률 | 많은 현장이 60-70%인데도 모름, 80-85%면 매우 양호 | B (벤더 주장) | Deposco |
| 엔지니어드 표준 | time study 또는 MSD/MOST. 작업 표준 점수 100 = 합리적 하루 노력. PF&D 허용치는 현장별 | B | Logistics Viewpoints, Infios |
| PF&D 허용치 | 10-15% (경험칙) | C | - |
| 감독자 시간별 KPI | 시간별 pick 속도, dock 활용, 오류율, **cutoff 전 pick backlog vs 배치된 인력** | B | cleverence, ProGlove 문서 |
| KPI 정의 | lines/h(idle 제외), units/h(직접 노동시간 대비), 오류율 | B | ProGlove, Cleverence |
| WERC 인기 지표 | on-time shipments, dock-to-stock(시간), 창고 평균/피크 용량 사용률, 백오더 % | B | MMH 2026 |
| 예외 보고 채널 | RF/PDA에서 short 보고, 무전(radio)으로 리더 호출, 구두, 화이트보드/보드(백오더, 긴급 주문) | C | 일반 관행 |

**실제 지휘 계통 (C).** supervisor -> team lead(또는 선임 picker) -> picker/지게차/packer. 예외는 낮은 계층이 먼저 해결(옆 피커에게 묻기, 위치 재확인)하고, 해결 안 되면 lead가 cycle count 요청, supervisor가 short 승인/대체재 허락. short 확정 전 "한 번 더 찾아봐" 절차 때문에 단일 line에 3-10분 걸리는 경우가 많다.

---

## 8. 시뮬레이터가 흔히 놓치는 현실 갭 (요약)

1. 완벽한 재고: 위치/수량 오류, phantom stock, short 처리 지연이 없음.
2. 피커 속도가 모두 동일: 실제로는 +-20% 분산(A)과 학습 곡선, 신입 효과.
3. 통로 점유와 blocking을 확률로 처리: 물리적 점유(카트, 추월 불가, 입구 대기)가 필요.
4. 보충을 순식간에 처리: 보충 truck이 통로를 점유하고 피커를 막으며 빈 face가 대기를 만든다.
5. 입고 변동: 트럭 지각/동시 도착, 카톤 불일치, 스캔 실패, staging 적체.
6. 휴식/교대 시작, 로그인/장비 대기 같은 비생산 시간(활용률 100%로 가정).
7. wave tail과 cutoff 직전 몰림, 우선 주문 삽입, 지각 처리.
8. 정보 지연: 문서 릴리스, supervisor 승인 대기, 무전 응답 지연.
9. 피커의 경로 이탈과 "한 번에 몰아 pick" 습관.
10. 설비 변수: PDA 배터리/Wi-Fi 끊김, 프린터 용지/라벨 부족, 박스 재고.

---

## 9. 우선순위 10대 realism 기능

1. **통로 물리 점유 모델** (1.47 m, 카트 입구 주차/통로 내 정차, 추월 불가, 비켜주기/대기). 우선순위 최고. 4.4절.
2. **시간 구성요소 기반 pick 모델** (보행 1.0-1.4 m/s, touch/scan/탐색 분리) + 피커별 속도 분산 +-20%, 학습 효과 (A: Batt & Gallino). lines/h 60-120을 검증 목표로 삼는다.
3. **재고 부정확/short 파이프라인** (위치 정확도 98-99.5%, phantom stock, short 확정 -> 재탐색 -> 리더 확인 -> cycle count 요청 -> 재배정).
4. **보충 3종 트리거와 통로 lock** (min/max, wave-time, 긴급) + reach truck 공유(put-away와 interleave).
5. **Wave/cutoff 엔진과 supervisor 판단** (wave 3-4개, rush 삽입, tail, cutoff 전 backlog 인지, 인력 재배치).
6. **Directed put-away + override + check digit 확인** (제안 위치 막힘 시 override, 위치 오류의 씨앗).
7. **입고 변동성** (도착 지연, ASN 불일치, 검수 샘플링, staging 체류, 지게차 자원 경쟁).
8. **Pack station 대기열/병목과 order 완성 조건** (picker:packer 산식 5절, 스캔 verify 오류 재작업).
9. **출고 lane/bay/pickup 시각과 지각 주문 처리** (carrier별 lane, 부분 pallet, 트럭 지각, 롤오버).
10. **커뮤니케이션 지연과 예외 채널** (PDA 보고, 무전, 구두; 응답 지연 분포; 휴식/교대/로그인 비생산 시간).

---

## 출처 목록

A (원문 확인):
- de Koster, Le-Duc, Roodbergen (2007), Design and control of warehouse order picking, EJOR 182(2) 481-501: https://pure.eur.nl/ws/portalfiles/portal/46713708/DesignandControl_2007.pdf
- Batt & Gallino (2018), Finding a Needle in a Haystack, Management Science: https://business.wisc.edu/wp-content/uploads/2018/01/batt-robert-j-pick-worker-performance.pdf

B (기사/벤더/스니펫):
- MMH Replenishment 101: https://www.mmh.com/article/replenishment_101_tipping_the_scales_in_favor_of_productivity/features
- MMH London Drugs: https://www.mmh.com/article/london_drugs_cures_its_picking
- MMH waveless: https://www.mmh.com/article/the_catch_in_going_waveless/inventory
- MMH WERC 2026 report: https://www.mmh.com/article/wercs_2026_dc_measures_report_delivers_benchmarks/warehouse
- MMH Sign, seal and deliver: https://www.mmh.com/article/warehouse_basics_sign_seal_and_deliver_on_customer_promises
- Logistics Viewpoints waves: https://logisticsviewpoints.com/2010/11/15/creating-waves-of-work-for-the-warehouse/
- Logistics Viewpoints labor standards: https://logisticsviewpoints.com/2010/09/07/warehousing-labor-standards-basics-part-1/
- Cleverence pick-rate benchmark (모델): https://www.cleverence.com/researches/pick-rate-benchmarking-lines-per-hour-by-sku-and-distance-4837
- Racklify container unloading: https://racklify.com/encyclopedia/how-warehouses-calculate-container-unloading-costs-and-labour/
- Container News: https://container-news.com/new-jersey-container-unloading-timelines-every-warehouse-manager-should-track/
- Oracle WMS Cloud directed put-away: https://docs.oracle.com/en/cloud/saas/warehouse-management/22d/owmol/system-directed-putaway.html
- Infor put-away verification: https://docs.infor.com/wms/11.5.x/en-us/sceolh/pwi1612894067799.html
- SAP EWM warehouse orders: https://help.sap.com/saphelp_ewm91/helpdata/en/48/890776d2b21b5ae10000000a42189c/content.htm
- Microsoft D365 replenishment: https://learn.microsoft.com/en-us/dynamics365/supply-chain/warehousing/replenishment
- Opendock dock scheduling: https://blog.opendock.com/what-is-dock-scheduling ; DAT live load: https://www.dat.com/resources/what-is-a-live-load-in-trucking
- Honeywell WERC metrics: https://www.honeywell.com/us/en/news/featured-stories/2020/02/which-metrics-matter-most-to-dc-operations
- Yale WERC infographic: https://www.yale.com/globalassets/coms/yale/north-america/documents/white-papers/snack-drawer/yale-dcmetrics-infographic.pdf
- DeHoratius & Raman (2008), Inventory record inaccuracy: https://econpapers.repec.org/RePEc:inm:ormnsc:v:54:y:2008:i:4:p:627-641
- Gue, Meller, Skufca (2006): https://lin-web.clarkson.edu/~jskufca/aislesk.pdf (본문 미접근, 스니펫 요약)
- Leroy et al. (2025) 경로 이탈, C&IE DOI 10.1016/j.cie.2025.111019 (스니펫)
- ShipHero pack case: https://www.shiphero.com/case-studies/how-shipheros-direct-pack-to-light-hit-555-items-hour
- Cisco-Eagle aisle safety: https://www.cisco-eagle.com/blog/2012/06/22/protecting-order-pickers-in-rack-aisles/
- Cisco-Eagle pick productivity (스니펫): https://www.cisco-eagle.com/blog/2014/02/12/quick-guide-to-order-picking-methods-productivity
- Deposco labor utilization: https://deposco.com/blog/warehouse-labor-utilization-vs-efficiency/
- OSHA narrow aisles: https://osha.gov/etools/powered-industrial-trucks/workplace/narrow-aisles
- 한국 CJ대한통운 풀필먼트/메가허브: https://cjnews.cj.net/ (검색 스니펫)
