import path from 'node:path';
import url from 'node:url';
import { Sequelize } from 'sequelize';
import { Umzug, SequelizeStorage } from 'umzug';
import { initTeacher, Teacher } from './models/Teacher.ts';
import { initMagicLink, MagicLink } from './models/MagicLink.ts';
import { initSession, Session } from './models/Session.ts';
import { initClass, ClassModel } from './models/Class.ts';
import { initStudent, Student } from './models/Student.ts';
import { initStudentToken, StudentToken } from './models/StudentToken.ts';
import { initClassSettings, ClassSettings } from './models/ClassSettings.ts';
import { initChatTurn, ChatTurn } from './models/ChatTurn.ts';
import { initConversation, Conversation } from './models/Conversation.ts';
import { initMessage, Message } from './models/Message.ts';
import { initUsageRecord, UsageRecord } from './models/UsageRecord.ts';
import { initAssignment, Assignment } from './models/Assignment.ts';
import { initAssignmentMaterial, AssignmentMaterial } from './models/AssignmentMaterial.ts';
import { initBilling, Billing } from './models/Billing.ts';
import * as initMigration from './migrations/20260522-init.ts';
import * as classSettingsMigration from './migrations/20260523-class-settings.ts';
import * as conversationLogsMigration from './migrations/20260524-conversation-logs.ts';
import * as assignmentsMigration from './migrations/20260525-assignments.ts';
import * as billingMigration from './migrations/20260526-billing.ts';

export interface Db {
  sequelize: Sequelize;
  Teacher: typeof Teacher;
  MagicLink: typeof MagicLink;
  Session: typeof Session;
  Class: typeof ClassModel;
  Student: typeof Student;
  StudentToken: typeof StudentToken;
  ClassSettings: typeof ClassSettings;
  ChatTurn: typeof ChatTurn;
  Conversation: typeof Conversation;
  Message: typeof Message;
  UsageRecord: typeof UsageRecord;
  Assignment: typeof Assignment;
  AssignmentMaterial: typeof AssignmentMaterial;
  Billing: typeof Billing;
}

export interface InitDbOptions {
  /**
   * A connection URI (`mysql://…` for prod, `sqlite::memory:` for tests) or a pre-built Sequelize.
   * Defaults to `sqlite::memory:` when no DATABASE_URL is set, but production should always pass MySQL.
   */
  uri?: string;
  /** Quiet down Sequelize's per-query logging. */
  logging?: boolean;
}

export async function initDb(opts: InitDbOptions = {}): Promise<Db> {
  const uri = opts.uri && opts.uri.length > 0 ? opts.uri : undefined;
  const sequelize = uri
    ? new Sequelize(uri, { logging: opts.logging ? console.log : false })
    : new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: opts.logging ? console.log : false });

  const Teacher_ = initTeacher(sequelize);
  const MagicLink_ = initMagicLink(sequelize);
  const Session_ = initSession(sequelize);
  const Class_ = initClass(sequelize);
  const Student_ = initStudent(sequelize);
  const StudentToken_ = initStudentToken(sequelize);
  const ClassSettings_ = initClassSettings(sequelize);
  const ChatTurn_ = initChatTurn(sequelize);
  const Conversation_ = initConversation(sequelize);
  const Message_ = initMessage(sequelize);
  const UsageRecord_ = initUsageRecord(sequelize);
  const Assignment_ = initAssignment(sequelize);
  const AssignmentMaterial_ = initAssignmentMaterial(sequelize);
  const Billing_ = initBilling(sequelize);

  // Associations
  MagicLink_.belongsTo(Teacher_, { foreignKey: 'teacherId' });
  Teacher_.hasMany(MagicLink_, { foreignKey: 'teacherId' });

  Session_.belongsTo(Teacher_, { foreignKey: 'teacherId' });
  Teacher_.hasMany(Session_, { foreignKey: 'teacherId' });

  Class_.belongsTo(Teacher_, { foreignKey: 'teacherId' });
  Teacher_.hasMany(Class_, { foreignKey: 'teacherId' });

  Student_.belongsTo(Class_, { foreignKey: 'classId' });
  Class_.hasMany(Student_, { foreignKey: 'classId' });

  StudentToken_.belongsTo(Student_, { foreignKey: 'studentId' });
  Student_.hasMany(StudentToken_, { foreignKey: 'studentId' });

  ClassSettings_.belongsTo(Class_, { foreignKey: 'classId' });
  Class_.hasOne(ClassSettings_, { foreignKey: 'classId' });

  ChatTurn_.belongsTo(Student_, { foreignKey: 'studentId' });
  Student_.hasMany(ChatTurn_, { foreignKey: 'studentId' });

  Conversation_.belongsTo(Student_, { foreignKey: 'studentId' });
  Student_.hasMany(Conversation_, { foreignKey: 'studentId' });
  Conversation_.belongsTo(Class_, { foreignKey: 'classId' });
  Class_.hasMany(Conversation_, { foreignKey: 'classId' });

  Message_.belongsTo(Conversation_, { foreignKey: 'conversationId' });
  Conversation_.hasMany(Message_, { foreignKey: 'conversationId' });

  UsageRecord_.belongsTo(Student_, { foreignKey: 'studentId' });
  Student_.hasMany(UsageRecord_, { foreignKey: 'studentId' });
  UsageRecord_.belongsTo(Class_, { foreignKey: 'classId' });
  Class_.hasMany(UsageRecord_, { foreignKey: 'classId' });

  Assignment_.belongsTo(Class_, { foreignKey: 'classId' });
  Class_.hasMany(Assignment_, { foreignKey: 'classId' });
  AssignmentMaterial_.belongsTo(Assignment_, { foreignKey: 'assignmentId' });
  Assignment_.hasMany(AssignmentMaterial_, { foreignKey: 'assignmentId' });
  Conversation_.belongsTo(Assignment_, { foreignKey: 'assignmentId' });
  Assignment_.hasMany(Conversation_, { foreignKey: 'assignmentId' });

  Billing_.belongsTo(Teacher_, { foreignKey: 'teacherId' });
  Teacher_.hasOne(Billing_, { foreignKey: 'teacherId' });

  return {
    sequelize,
    Teacher: Teacher_,
    MagicLink: MagicLink_,
    Session: Session_,
    Class: Class_,
    Student: Student_,
    StudentToken: StudentToken_,
    ClassSettings: ClassSettings_,
    ChatTurn: ChatTurn_,
    Conversation: Conversation_,
    Message: Message_,
    UsageRecord: UsageRecord_,
    Assignment: Assignment_,
    AssignmentMaterial: AssignmentMaterial_,
    Billing: Billing_,
  };
}

export async function migrate(sequelize: Sequelize): Promise<void> {
  const umzug = new Umzug({
    migrations: [
      { name: '20260522-init', ...initMigration },
      { name: '20260523-class-settings', ...classSettingsMigration },
      { name: '20260524-conversation-logs', ...conversationLogsMigration },
      { name: '20260525-assignments', ...assignmentsMigration },
      { name: '20260526-billing', ...billingMigration },
    ],
    context: sequelize.getQueryInterface(),
    storage: new SequelizeStorage({ sequelize }),
    logger: undefined,
  });
  await umzug.up();
}

// kept for tests that want a quick "create tables, don't bother with migration metadata"
export async function syncForTests(sequelize: Sequelize): Promise<void> {
  await sequelize.sync({ force: true });
}

// helps callers compute the migrations dir path if they want to add more in future
export function migrationsDir(): string {
  const here = path.dirname(url.fileURLToPath(import.meta.url));
  return path.join(here, 'migrations');
}
