export function getContactImportValues(record) {
  const name =
    record.name ||
    record.nama ||
    record.fullname ||
    record['full name'] ||
    record.displayname ||
    record['saved name'] ||
    record['public name'] ||
    '';
  const phone =
    record.phone ||
    record['phone number'] ||
    record['nomor telepon'] ||
    record.telepon ||
    record.mobile ||
    record['formatted phone'] ||
    '';

  return {
    name: String(name).trim(),
    phone: String(phone).replace(/\D/g, ''),
  };
}
