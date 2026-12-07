export function accountErrorMessage(error, t) {
  if (error?.code === 'DUPLICATE_ACCOUNT_IDENTITY'
    || (error?.code === '23505' && /email address or mobile number|already used by another QRAlalay account/i.test(error?.message || ''))) {
    return t('duplicateAccountIdentity');
  }
  if ((error?.code === '22023' || error?.code === undefined) && /valid mobile number/i.test(error?.message || '')) return t('invalidAccountMobile');
  if (error?.code === undefined && /valid email address/i.test(error?.message || '')) return t('invalidEmailBody');
  return error?.message || t('pleaseTryAgain');
}
