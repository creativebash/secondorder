// Frozen limits for the 3.5M-token Order 2 study.
// The model window is 4M tokens; keep 200k of headroom for instructions,
// schema and output. Provider-reported usage remains the authority.
export const MAX_REQUEST_INPUT_TOKENS=3_800_000
// Large full-corpus requests can take an hour or more to finish.
export const REQUEST_TIMEOUT_MS=5_400_000
// Reasoning tokens share the output allowance. A 95-paper Order 1 reached
// the previous 48k cap without returning a complete structured result.
export const MAX_OUTPUT_TOKENS=96_000
// Selection caps: ~100 primary + ~45 external is ~145 papers, which is
// ~3.5M input at the measured ~24k tokens per paper.
export const MAX_PRIMARY_PAPERS=100
export const MAX_EXTERNAL_PAPERS=45

export type AccessMode='PAID'|'SESSION'|'FREE_WINDOW'
export function accessMode(env:NodeJS.ProcessEnv=process.env):AccessMode{
 if(env.SECONDORDER_PAID_ACCESS==='1')return 'PAID'
 if(env.SECONDORDER_LOCAL_SESSION==='1'&&!!env.SECONDORDER_BUDGET_ROOT)return 'SESSION'
 return 'FREE_WINDOW'
}
