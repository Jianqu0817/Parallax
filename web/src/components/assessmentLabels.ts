import type { Ability, AbilityRecord } from '../../../contracts/v03.ts';

export const ABILITY_LABEL: Record<Ability, string> = {
  explain: '解释',
  derive: '推导',
  compare: '比较',
  implement: '实现与实验',
  critique: '批判改进',
};

export const EVIDENCE_STATUS_LABEL: Record<AbilityRecord['status'], string> = {
  supported: '本次独立表现',
  assisted: '借助线索',
  pending: '评估待核',
  partial: '局部表现',
  insufficient: '证据不足',
  counter: '存在反证',
  withdrawn: '已撤回',
};
