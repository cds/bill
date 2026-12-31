'use client';

import type { CommonPowerSyncDatabase } from '@powersync/web';
import { getStateName, normalizeGstin, normalizeStateCode, type GstRegistrationType } from '@/lib/gst';

export type NewOfflineParty = {
  name: string;
  billing_name?: string | null;
  phone?: string | null;
  address?: string | null;
  gstin?: string | null;
  gst_registration_type?: GstRegistrationType;
  address_line1?: string | null;
  address_line2?: string | null;
  city?: string | null;
  state_code?: string | null;
  state_name?: string | null;
  pincode?: string | null;
  country?: string | null;
  type: 'customer' | 'supplier';
};

export type OfflinePartyStatus = 'pending' | 'synced' | 'rejected';

export async function savePartyLocally(
  database: CommonPowerSyncDatabase,
  tenantId: string,
  party: NewOfflineParty,
) {
  if (!tenantId.trim()) {
    throw new Error('A tenant ID is required to save an offline party.');
  }
  if (!party.name.trim()) {
    throw new Error('Party name is required.');
  }
  if (!globalThis.crypto?.randomUUID) {
    throw new Error('This browser does not support secure UUID generation for offline records.');
  }

  const id = globalThis.crypto.randomUUID();
  const now = new Date().toISOString();
  const gstin = normalizeGstin(party.gstin);
  const stateCode = normalizeStateCode(party.state_code) ?? (gstin ? gstin.slice(0, 2) : null);
  const stateName = stateCode ? (party.state_name?.trim() || getStateName(stateCode)) : null;
  const registrationType: GstRegistrationType = gstin
    ? 'registered'
    : (party.gst_registration_type ?? 'unregistered');
  const addressLine1 = party.address_line1?.trim() || null;
  const addressLine2 = party.address_line2?.trim() || null;
  const city = party.city?.trim() || null;
  const pincode = party.pincode?.trim() || null;
  const country = party.country?.trim() || 'India';

  await database.writeTransaction(async (transaction) => {
    // 1. Queue into offline_parties for upload to server
    await transaction.execute(
      `INSERT INTO offline_parties
        (id, tenant_id, name, billing_name, phone, address, gstin, gst_registration_type,
         address_line1, address_line2, city, state_code, state_name, pincode, country,
         type, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        tenantId,
        party.name.trim(),
        party.billing_name?.trim() || null,
        party.phone?.trim() || null,
        party.address?.trim() || null,
        gstin,
        registrationType,
        addressLine1,
        addressLine2,
        city,
        stateCode,
        stateName,
        pincode,
        country,
        party.type,
        now,
      ],
    );

    // 2. Insert into party_sync_status to track local sync lifecycle
    await transaction.execute(
      `INSERT INTO party_sync_status
        (id, tenant_id, status, error, server_party_id, updated_at)
       VALUES (?, ?, ?, NULL, NULL, ?)`,
      [id, tenantId, 'pending', now],
    );

    // 3. Insert into local parties table so it is immediately searchable and visible
    await transaction.execute(
      `INSERT OR REPLACE INTO parties
        (id, tenant_id, name, billing_name, phone, address, gstin, gst_registration_type,
         address_line1, address_line2, city, state_code, state_name, pincode, country,
         type, balance, created_at, updated_at,
         deleted_at, created_from_offline, offline_operation_id, offline_payload_snapshot)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, NULL, 1, ?, ?)`,
      [
        id,
        tenantId,
        party.name.trim(),
        party.billing_name?.trim() || null,
        party.phone?.trim() || null,
        party.address?.trim() || null,
        gstin,
        registrationType,
        addressLine1,
        addressLine2,
        city,
        stateCode,
        stateName,
        pincode,
        country,
        party.type,
        now,
        now,
        id,
        JSON.stringify(party),
      ],
    );
  });

  return id;
}

export async function setPartySyncStatus(
  database: CommonPowerSyncDatabase,
  partyId: string,
  tenantId: string | null,
  status: OfflinePartyStatus,
  error: string | null,
  serverPartyId: string | null = null,
) {
  const query = `UPDATE party_sync_status
                 SET status = ?, error = ?, server_party_id = ?, updated_at = ?
                 WHERE id = ?`;
  const args = [
    status,
    error,
    serverPartyId,
    new Date().toISOString(),
    partyId,
  ];
  if (tenantId) {
    await database.execute(`${query} AND tenant_id = ?`, [...args, tenantId]);
    return;
  }
  await database.execute(query, args);
}
