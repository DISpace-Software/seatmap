import 'dart:typed_data';

import 'ekipo_store.dart';

String leaveDate(DateTime d) =>
    '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

/// Counting is a policy decision. Production balances and transitions are always
/// validated by the server; this calculation also powers the isolated preview.
List<String> chargeableDates(
  String from,
  String until,
  String kind,
  Map policy,
) {
  final a = DateTime.parse(from), b = DateTime.parse(until);
  if (a.year != b.year || b.isBefore(a)) throw StateError('date-range');
  final result = <String>[];
  for (
    var d = DateTime.utc(a.year, a.month, a.day);
    !d.isAfter(DateTime.utc(b.year, b.month, b.day));
    d = d.add(const Duration(days: 1))
  ) {
    if (kind == 'sick' ||
        ((policy['workdays'] ?? [1, 2, 3, 4, 5]).contains(d.weekday % 7) &&
            !(policy['holidays'] ?? []).contains(leaveDate(d)))) {
      result.add(leaveDate(d));
    }
  }
  return result;
}

class LeaveService {
  LeaveService(this.store);
  final EkipoStore store;
  static final _previews = Expando<LeaveService>();
  static LeaveService forStore(EkipoStore store) =>
      _previews[store] ??= LeaveService(store);
  final List<Map<String, dynamic>> _requests = [];
  final Map<String, Map<String, dynamic>> _policies = {};
  final Map<String, Uint8List> _documents = {};
  int get user => store.actorId ?? 1;
  bool get owner => ['owner', 'developer'].contains(store.role.toLowerCase());
  Map<String, dynamic> policy(int id, int year) =>
      _policies['$id:$year'] ??
      {
        'paid': 20,
        'unpaid': 60,
        'workdays': [1, 2, 3, 4, 5],
        'holidays': <String>[],
      };
  int used(int id, int year, String kind) => _requests
      .where(
        (r) =>
            r['userId'] == id &&
            r['from'].startsWith('$year') &&
            r['kind'] == kind &&
            r['status'] == 'approved',
      )
      .fold(0, (n, r) => n + (r['dates'] as List).length);
  Map<String, dynamic> balance(int id, int year) => {
    'year': year,
    'policy': policy(id, year),
    'paidUsed': used(id, year, 'paid'),
    'unpaidUsed': used(id, year, 'unpaid'),
    'requests': _requests
        .where((r) => r['userId'] == id && r['from'].startsWith('$year'))
        .toList(),
  };
  Future<Map<String, dynamic>> load(int year) async {
    if (store.api != null) {
      return store.api!.request('GET', '/api/ekipo/leave?year=$year');
    }
    return {
      'mine': balance(user, year),
      'canApprove': owner,
      'team': _requests.where((r) => r['from'].startsWith('$year')).toList(),
      'staff': owner
          ? [
              {
                'id': user,
                'name': store.actorName,
                'balance': balance(user, year),
              },
            ]
          : [],
    };
  }

  Future<void> request(String kind, String from, String until) async {
    if (store.api != null) {
      await store.api!.request('POST', '/api/ekipo/leave', {
        'kind': kind,
        'from': from,
        'until': until,
      });
      return;
    }
    final dates = chargeableDates(
      from,
      until,
      kind,
      policy(user, DateTime.parse(from).year),
    );
    if (dates.isEmpty) throw StateError('no-days');
    if (_requests.any(
      (r) =>
          r['userId'] == user &&
          ['pending', 'approved'].contains(r['status']) &&
          r['from'].compareTo(until) <= 0 &&
          r['until'].compareTo(from) >= 0,
    )) {
      throw StateError('overlap');
    }
    _requests.add({
      'id': DateTime.now().microsecondsSinceEpoch.toString(),
      'userId': user,
      'name': store.actorName,
      'kind': kind,
      'from': from,
      'until': until,
      'dates': dates,
      'status': 'pending',
    });
  }

  Future<void> decide(Map r, String action, String note) async {
    if (store.api != null) {
      await store.api!.request('POST', '/api/ekipo/leave/${r['id']}/decision', {
        'action': action,
        'note': note,
      });
      return;
    }
    if (action == 'withdraw') {
      if (r['userId'] != user || r['status'] != 'pending') {
        throw StateError('permission');
      }
    } else {
      if (!owner) throw StateError('permission');
      if (!['approve', 'reject', 'cancel'].contains(action) ||
          (action == 'cancel'
              ? r['status'] != 'approved'
              : r['status'] != 'pending')) {
        throw StateError('processed');
      }
      if (['reject', 'cancel'].contains(action) && note.trim().isEmpty) {
        throw StateError('reason');
      }
      if (action == 'approve') {
        if (r['kind'] == 'sick' && !_documents.containsKey(r['id'])) {
          throw StateError('certificate');
        }
        final year = DateTime.parse(r['from']).year;
        if (r['kind'] != 'sick' &&
            used(r['userId'], year, r['kind']) + (r['dates'] as List).length >
                policy(r['userId'], year)[r['kind']]) {
          throw StateError('balance');
        }
        if (store.shifts.any(
          (s) =>
              r['userId'] == user &&
              leaveDate(s.date).compareTo(r['from']) >= 0 &&
              leaveDate(s.date).compareTo(r['until']) <= 0,
        )) {
          throw StateError('shifts');
        }
      }
    }
    r['status'] = action == 'approve'
        ? 'approved'
        : action == 'reject'
        ? 'rejected'
        : 'cancelled';
    r['decisionNote'] = note;
    r['decidedAt'] = DateTime.now().toIso8601String();
  }

  Future<void> setPolicy(int id, int year, Map<String, dynamic> p) async {
    if (store.api != null) {
      await store.api!.request('PUT', '/api/ekipo/leave/policy/$id/$year', p);
      return;
    }
    if (!owner) throw StateError('permission');
    if ((p['workdays'] as List).isEmpty ||
        [
          'paid',
          'unpaid',
        ].any((k) => p[k] < used(id, year, k) || p[k] < 0 || p[k] > 366)) {
      throw StateError('policy');
    }
    _policies['$id:$year'] = p;
  }

  static String mime(Uint8List b) {
    if (b.length > 5 * 1024 * 1024 || b.length < 5) throw StateError('file');
    if (b[0] == 37 && b[1] == 80 && b[2] == 68 && b[3] == 70 && b[4] == 45) {
      return 'application/pdf';
    }
    if (b.length >= 8 &&
        [
          137,
          80,
          78,
          71,
          13,
          10,
          26,
          10,
        ].asMap().entries.every((e) => b[e.key] == e.value)) {
      return 'image/png';
    }
    if (b[0] == 255 && b[1] == 216 && b[2] == 255) return 'image/jpeg';
    throw StateError('file');
  }

  Future<void> attach(Map r, Uint8List bytes) async {
    final type = mime(bytes);
    if (store.api != null) {
      await store.api!.uploadCertificate(r['id'], bytes, type);
      return;
    }
    if (r['userId'] != user || r['status'] != 'pending' || r['kind'] != 'sick') {
      throw StateError('permission');
    }
    _documents[r['id']] = bytes;
    r['documentId'] = r['id'];
    r['documentMime'] = type;
  }

  Future<Uint8List> document(Map r) async {
    if (store.api != null) return store.api!.certificate(r['id']);
    if (!owner && r['userId'] != user) throw StateError('permission');
    return _documents[r['id']]!;
  }
}
