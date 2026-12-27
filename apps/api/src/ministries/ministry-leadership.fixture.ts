export function leadershipDb() {
  return {
    $queryRaw: jest.fn().mockResolvedValue([]),
    person: { findFirst: jest.fn().mockResolvedValue({ id: "p-lider" }), findMany: jest.fn().mockResolvedValue([]) },
    grant: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      create: jest.fn().mockResolvedValue({}),
    },
    ministryRosterModuleLeader: {
      findMany: jest.fn().mockResolvedValue([]),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    ministryMembership: {
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      findUnique: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue({}),
      create: jest.fn().mockResolvedValue({}),
    },
    user: { findMany: jest.fn().mockResolvedValue([]) },
    role: { findUnique: jest.fn().mockResolvedValue({ id: "member-role" }) },
    authSession: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
  };
}
