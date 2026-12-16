import '@adonisjs/core/types/http'

type ParamValue = string | number | bigint | boolean

export type ScannedRoutes = {
  ALL: {
    'home': { paramsTuple?: []; params?: {} }
    'session.create': { paramsTuple?: []; params?: {} }
    'session.store': { paramsTuple?: []; params?: {} }
    'dashboard': { paramsTuple?: []; params?: {} }
    'monthly_wizard.index': { paramsTuple?: []; params?: {} }
    'brokers.index': { paramsTuple?: []; params?: {} }
    'brokers.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'brokers.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'family_profiles.index': { paramsTuple?: []; params?: {} }
    'family_profiles.create': { paramsTuple?: []; params?: {} }
    'family_profiles.store': { paramsTuple?: []; params?: {} }
    'family_profiles.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'family_profiles.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'family_profiles.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'family_profiles.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'broker_cases.store': { paramsTuple?: []; params?: {} }
    'batch_runs.store': { paramsTuple?: []; params?: {} }
    'reply_scans.store': { paramsTuple?: []; params?: {} }
    'system_checks.index': { paramsTuple?: []; params?: {} }
    'system_checks.store': { paramsTuple?: []; params?: {} }
    'session.destroy': { paramsTuple?: []; params?: {} }
  }
  GET: {
    'home': { paramsTuple?: []; params?: {} }
    'session.create': { paramsTuple?: []; params?: {} }
    'dashboard': { paramsTuple?: []; params?: {} }
    'monthly_wizard.index': { paramsTuple?: []; params?: {} }
    'brokers.index': { paramsTuple?: []; params?: {} }
    'brokers.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'family_profiles.index': { paramsTuple?: []; params?: {} }
    'family_profiles.create': { paramsTuple?: []; params?: {} }
    'family_profiles.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'family_profiles.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'system_checks.index': { paramsTuple?: []; params?: {} }
  }
  HEAD: {
    'home': { paramsTuple?: []; params?: {} }
    'session.create': { paramsTuple?: []; params?: {} }
    'dashboard': { paramsTuple?: []; params?: {} }
    'monthly_wizard.index': { paramsTuple?: []; params?: {} }
    'brokers.index': { paramsTuple?: []; params?: {} }
    'brokers.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'family_profiles.index': { paramsTuple?: []; params?: {} }
    'family_profiles.create': { paramsTuple?: []; params?: {} }
    'family_profiles.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'family_profiles.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'system_checks.index': { paramsTuple?: []; params?: {} }
  }
  POST: {
    'session.store': { paramsTuple?: []; params?: {} }
    'family_profiles.store': { paramsTuple?: []; params?: {} }
    'broker_cases.store': { paramsTuple?: []; params?: {} }
    'batch_runs.store': { paramsTuple?: []; params?: {} }
    'reply_scans.store': { paramsTuple?: []; params?: {} }
    'system_checks.store': { paramsTuple?: []; params?: {} }
    'session.destroy': { paramsTuple?: []; params?: {} }
  }
  PUT: {
    'brokers.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'family_profiles.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
  PATCH: {
    'brokers.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'family_profiles.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
  DELETE: {
    'family_profiles.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
}
declare module '@adonisjs/core/types/http' {
  export interface RoutesList extends ScannedRoutes {}
}