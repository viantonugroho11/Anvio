# 08 — Prioritized Implementation Roadmap

Prinsip urutan: **korektness & keamanan fondasi sebelum otonomi.** Pembelajaran otomatis dan skill otomatis bergantung pada sesi yang andal, tool yang dibatasi policy, dan channel yang tidak mati — jadi fitur "pintar" sengaja dijadwalkan belakangan, dan langkah pertamanya justru _mengurangi_ otonomi (mematikan auto-publish).

Detail setiap task (problem, perubahan, acceptance) ada di [07-remaining-gap-breakdown.md](07-remaining-gap-breakdown.md).

## Milestone

![Milestone](../../assets/diagrams/audit-phase-2-08-prioritized-implementation-roadmap-1.svg)

(Satuan sumbu = urutan relatif, bukan estimasi minggu.)

## M1 — Hotfix keamanan & integritas data (semua S/M, independen)

| Task  | Kenapa sekarang                                                     | Regression risk                                    |
| ----- | ------------------------------------------------------------------- | -------------------------------------------------- |
| T-001 | Jalur aktif prompt-injection → skill permanen; default terbuka      | Rendah; ubah expectation test `phase-l6`           |
| T-002 | Facts tak tepercaya masuk blok identitas; duplikat memenuhi 20 slot | Rendah                                             |
| T-003 | Menyimpan soul diam-diam mematikan approval & policy                | Sedang (format file) — butuh fixture SOUL.md nyata |
| T-005 | Satu frame rusak mematikan semua channel                            | Rendah                                             |
| T-007 | Secret bocor bila tool eksekusi diaktifkan                          | Sedang (script user yang bergantung env)           |
| T-012 | Satu token kedaluwarsa = gateway tidak boot                         | Rendah                                             |
| T-020 | Gate evolution tidak konsisten                                      | Rendah                                             |

Exit criteria M1: probe Q1, Q2, Q3, Q5 berbalik; tidak ada test existing yang gagal kecuali yang sengaja diubah (`phase-l6` auto-promote).

## M2 — Fondasi eksekusi

**T-004 adalah keystone.** Desain minimal Level 1:

- `SessionRunQueue`: `Map<sessionId, Promise<void>>` chaining; handler `AGENT_RUN_REQUESTED` men-enqueue dan langsung return.
- Konkurensi global dibatasi (mis. 4 run paralel).
- Webhook mengembalikan 200 sebelum run.
- `RunJournal` (T-011) mencatat `queued/running/succeeded/failed/cancelled` + `leaseUntil` per run.

Lalu T-010 (AbortController ada di entri antrean), T-009 (resume = entri antrean baru dengan checkpoint), T-006 (policy), T-008 (budget).

Exit criteria M2: probe Q4 (versi worker) lulus tanpa deadlock; probe P1, P2, P4 berbalik; kill -9 saat run → sesi tidak macet.

## M3 — Reliabilitas channel & tool

Reconnect, dedup, outbound timeout, MCP fidelity, guard delegasi, override provider. Exit: test WS mock (stop tidak reconnect, backoff+jitter), probe Q6 & P7 berbalik.

## M4 — Kemampuan

ContextBuilder token-based (dengan recall berlabel), skill versioned + validator + permission, ACP stdio, cron timezone. Exit: test A1–A11 ACP; probe P6 berbalik; skill rollback teruji.

## M5 — Learning terukur

Hanya setelah M1–M4: outbox/DLQ, pattern detector, metrik reuse/failure, auto-publish **opt-in** untuk skill prosa private yang lulus validasi.

## Yang sengaja tidak dijadwalkan

- Evolusi soul otomatis (hanya proposal + approval, bagian dari T-034/M4 bila dibutuhkan).
- Framework planning baru; strategi ReAct + orchestrator yang ada cukup setelah T-008/T-021.
- Exactly-once delivery.

## Keputusan yang perlu dari pemilik proyek

1. **Auto-promote skill** (perilaku sengaja, diuji `phase-l6`): setuju diubah menjadi opt-in? Rekomendasi: ya.
2. **Format SOUL.md**: apakah `save()` boleh menolak overwrite file SOUL.md yang ditulis tangan (opsi paling aman), atau harus round-trip semua bagian?
3. **Target deploy channel**: apakah Level 1 (bus lokal) dimaksudkan untuk produksi multi-chat? Jika ya, T-004 adalah P0; jika hanya single-user lokal, P1.
