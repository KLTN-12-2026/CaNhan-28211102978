import { describe, expect, it } from 'vitest';
import type { UserProfile } from '@/api/contracts';
import { evaluateRouteAccess, resolvePostLoginDestination } from '@/app/route-guards';

const basePrefs = {
  categoryIds: [],
  defaultBudgetVnd: null,
  defaultPartySize: 2,
  pace: 'MODERATE' as const,
};

const memberUser: UserProfile = {
  id: 'USR001',
  email: 'minh.anh@example.com',
  fullName: 'Nguyễn Minh Anh',
  displayName: 'Minh Anh',
  avatarUrl: null,
  phone: '',
  role: 'MEMBER',
  permissions: [],
  preferences: basePrefs,
  updatedAt: '2027-01-01T00:00:00Z',
};

const staffDestUser: UserProfile = {
  ...memberUser,
  id: 'STF_NV001',
  role: 'STAFF',
  staffCode: 'NV001',
  staffStatus: 'ACTIVE',
  permissions: ['STAFF_DESTINATION', 'STAFF_REVIEW'],
};

const staffLockedUser: UserProfile = {
  ...staffDestUser,
  id: 'STF_NV003',
  staffCode: 'NV003',
  staffStatus: 'LOCKED',
};

const adminUser: UserProfile = {
  ...memberUser,
  id: 'ADM001',
  role: 'ADMIN',
  staffCode: 'ADM001',
  staffStatus: 'ACTIVE',
  permissions: ['STAFF_DESTINATION', 'STAFF_SERVICE', 'STAFF_BOOKING', 'STAFF_REVIEW', 'STAFF_PAYMENT_VIEW'],
};

describe('Route guards & RBAC', () => {
  it('redirects guests on authenticated routes preserving internal redirect URL', () => {
    const res = evaluateRouteAccess({ kind: 'authenticated' }, null, '/dat-dich-vu/SV001?date=2027-01-16&guests=2');
    expect(res).toEqual({
      allowed: false,
      action: 'redirect-login',
      loginUrl: `/dang-nhap?redirect=${encodeURIComponent('/dat-dich-vu/SV001?date=2027-01-16&guests=2')}`,
    });
  });

  it('forbids members and locked/invited staff from backoffice routes', () => {
    expect(evaluateRouteAccess({ kind: 'backoffice' }, memberUser, '/admin')).toMatchObject({
      allowed: false,
      action: 'forbidden',
    });
    expect(evaluateRouteAccess({ kind: 'backoffice' }, staffLockedUser, '/admin')).toMatchObject({
      allowed: false,
      action: 'forbidden',
    });
  });

  it('enforces granular staff permissions and admin-only routes', () => {
    expect(evaluateRouteAccess({ kind: 'backoffice', permission: 'STAFF_DESTINATION' }, staffDestUser, '/admin/destinations')).toEqual({
      allowed: true,
    });
    expect(evaluateRouteAccess({ kind: 'backoffice', permission: 'STAFF_SERVICE' }, staffDestUser, '/admin/services')).toMatchObject({
      allowed: false,
      action: 'forbidden',
    });
    expect(evaluateRouteAccess({ kind: 'backoffice', adminOnly: true }, staffDestUser, '/admin/staff')).toMatchObject({
      allowed: false,
      action: 'forbidden',
    });
    expect(evaluateRouteAccess({ kind: 'backoffice', adminOnly: true }, adminUser, '/admin/staff')).toEqual({
      allowed: true,
    });
  });

  it('prevents redirecting a member into /admin after login and isolates backoffice sessions to /admin', () => {
    expect(resolvePostLoginDestination(memberUser, '/admin/staff')).toBe('/ca-nhan');
    expect(resolvePostLoginDestination(memberUser, '/dat-dich-vu/SV001')).toBe('/dat-dich-vu/SV001');
    expect(resolvePostLoginDestination(adminUser, null)).toBe('/admin');
    expect(resolvePostLoginDestination(adminUser, '/ca-nhan')).toBe('/admin');
    expect(resolvePostLoginDestination(adminUser, '/admin/payments')).toBe('/admin/payments');

    expect(evaluateRouteAccess({ kind: 'backoffice' }, null, '/admin/payments')).toEqual({
      allowed: false,
      action: 'redirect-login',
      loginUrl: `/admin/login?redirect=${encodeURIComponent('/admin/payments')}`,
    });
    expect(evaluateRouteAccess({ kind: 'public' }, adminUser, '/')).toEqual({
      allowed: false,
      action: 'redirect-home',
      targetUrl: '/admin',
    });
    expect(evaluateRouteAccess({ kind: 'authenticated' }, staffDestUser, '/ca-nhan')).toEqual({
      allowed: false,
      action: 'redirect-home',
      targetUrl: '/admin',
    });
  });
});
