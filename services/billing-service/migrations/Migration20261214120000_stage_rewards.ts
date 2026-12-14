import { Migration } from '@mikro-orm/migrations';

export class Migration20261214120000_stage_rewards extends Migration {
  override name = 'Migration20261214120000_stage_rewards';

  override up(): void | Promise<void> {
    // Built switched off (decision 35): an empty table of rewards pays nothing.
    this.addSql(`insert into settings (key, version, value) values
      ('points.stageRewards', 1, '{}'),
      ('points.rewardMonthlyCap', 1, '100')`);
  }
}
