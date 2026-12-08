export const snapshotSchema = {
  credit: { tables: ['accounts','persons','applications','projection','credit_events','sessions','audit_reports'],
    keys: ['credit-aes.key','credit-index.key','credit-signing.pem','credit-signing.pub.pem'] },
  scoring: { tables: ['models','evaluations','active_model','bureau_cache','fraud_matches','bias_reports'],
    keys: ['scoring-aes.key','bureau-cache-index.key'] },
  portfolio: { tables: ['funds','loans','disbursements','installments','payments','arrangements','restructurings',
    'notifications','bureau_reports','provider_receipts','portfolio_outbox'], keys: ['portfolio-aes.key'] },
  education: { tables: ['courses','activities','progress','rewards'], keys: [] }
};
