import 'dart:convert';

const trainingDepartments = [
  'kitchen',
  'service',
  'bar',
  'management',
  'general',
];
bool trainingUrl(String value) {
  final uri = Uri.tryParse(value);
  return value.isEmpty ||
      uri != null &&
          uri.scheme == 'https' &&
          uri.host.isNotEmpty &&
          uri.userInfo.isEmpty;
}

/// Demo-only command policy; remote commands derive identity and permissions on the API.
Map<String, dynamic> applyTraining(
  List<Map<String, dynamic>> courses,
  List<Map<String, dynamic>> progress,
  String action,
  Map<String, dynamic> payload,
  int userId,
  bool manager,
  String newId,
) {
  final state = jsonDecode(
    jsonEncode({'courses': courses, 'progress': progress}),
  ) as Map<String, dynamic>;
  final cs = state['courses'] as List, ps = state['progress'] as List;
  void require(bool value) {
    if (!value) throw StateError('Invalid training action');
  }

  if (action == 'save') {
    require(manager);
    final index = cs.indexWhere((c) => c['id'] == payload['id']);
    require(payload['id'] == null || index >= 0);
    final old = index < 0 ? null : cs[index];
    require(old == null || old['revision'] == payload['revision']);
    final title = (payload['title'] as String? ?? '').trim(),
        description = payload['description'] as String? ?? '';
    final steps = payload['steps'] as List? ?? [];
    require(
      title.isNotEmpty &&
          title.length <= 160 &&
          description.length <= 2000 &&
          trainingDepartments.contains(payload['department']) &&
          steps.isNotEmpty &&
          steps.length <= 20 &&
          (old != null || cs.length < 100),
    );
    for (final s in steps) {
      require(
        (s['title'] as String).trim().isNotEmpty &&
            s['title'].length <= 160 &&
            (s['body'] as String).trim().isNotEmpty &&
            s['body'].length <= 10000 &&
            (s['url'] ?? '').length <= 2000 &&
            trainingUrl(s['url'] ?? ''),
      );
    }
    final course = {
      'id': old?['id'] ?? newId,
      'title': title,
      'description': description,
      'department': payload['department'],
      'revision': (old?['revision'] as int? ?? 0) + 1,
      'steps': [
        for (var i = 0; i < steps.length; i++)
          {
            'id': '$newId-$i',
            'title': steps[i]['title'],
            'body': steps[i]['body'],
            'url': steps[i]['url'] ?? '',
          },
      ],
    };
    if (index < 0) {
      cs.add(course);
    } else {
      cs[index] = course;
    }
  } else {
    final ci = cs.indexWhere((c) => c['id'] == payload['courseId']);
    require(ci >= 0);
    final c = cs[ci];
    require(c['revision'] == payload['revision']);
    final who = action == 'review' ? payload['userId'] : userId;
    var pi = ps.indexWhere(
      (p) =>
          p['courseId'] == c['id'] &&
          p['revision'] == c['revision'] &&
          p['userId'] == who,
    );
    if (action == 'review') {
      require(
        manager && who != userId && pi >= 0 && ps[pi]['status'] == 'review',
      );
      require(
        ['approved', 'returned'].contains(payload['decision']) &&
            (payload['feedback'] ?? '').length <= 2000 &&
            (payload['decision'] != 'returned' ||
                (payload['feedback'] as String? ?? '').trim().isNotEmpty),
      );
      ps[pi]['status'] = payload['decision'];
      ps[pi]['feedback'] = payload['feedback'] ?? '';
      ps[pi]['reviewedBy'] = userId;
    } else if (action == 'resubmit') {
      require(pi >= 0 && ps[pi]['status'] == 'returned');
      ps[pi]['status'] = 'review';
    } else {
      if (pi < 0) {
        ps.add({
          'courseId': c['id'],
          'revision': c['revision'],
          'userId': userId,
          'completedStepIds': <String>[],
          'status': 'progress',
        });
        pi = ps.length - 1;
      }
      final done = ps[pi]['completedStepIds'] as List,
          steps = c['steps'] as List;
      require(
        ps[pi]['status'] == 'progress' &&
            done.length < steps.length &&
            steps[done.length]['id'] == payload['stepId'],
      );
      done.add(payload['stepId']);
      if (done.length == steps.length) ps[pi]['status'] = 'review';
    }
  }
  return state;
}

List<Map<String, dynamic>> demoTrainingCourses() => [
  for (final entry in [
    [
      'kitchen',
      'Готвач',
      'Cook',
      ['Подготовка на станцията', 'Работа по техкарта', 'Предаване на смяната'],
      [
        'Prepare your station',
        'Follow the specification',
        'Hand over your shift',
      ],
    ],
    [
      'service',
      'Сервитьор',
      'Waiter',
      [
        'Подготовка на салона',
        'Посрещане и поръчка',
        'Приключване и обратна връзка',
      ],
      [
        'Prepare the dining room',
        'Welcome guests and take orders',
        'Close and collect feedback',
      ],
    ],
    [
      'bar',
      'Барман',
      'Bartender',
      ['Подготовка на бара', 'Рецепти и обслужване', 'Затваряне на бара'],
      ['Prepare the bar', 'Recipes and service', 'Close the bar'],
    ],
    [
      'management',
      'Управител',
      'Manager',
      ['Брифинг и задачи', 'Проверка на смяната', 'Предаване и отчет'],
      [
        'Briefing and assignments',
        'Review the shift',
        'Handover and reporting',
      ],
    ],
  ])
    {
      'id': 'demo-training-${entry[0]}',
      'title': entry[1],
      'titleEn': entry[2],
      'department': entry[0],
      'revision': 1,
      'description':
          'Примерна програма. Заменете материалите с правилата на ресторанта.',
      'descriptionEn':
          'Example programme. Replace materials with restaurant procedures.',
      'steps': [
        for (var i = 0; i < 3; i++)
          {
            'id': '${entry[0]}-$i',
            'title': (entry[3] as List)[i],
            'titleEn': (entry[4] as List)[i],
            'body': '1. Прегледайте вътрешната инструкция.\n2. Наблюдавайте демонстрация от отговорника.\n3. Изпълнете действието под наблюдение и обсъдете въпросите си.',
            'bodyEn': '1. Read the internal instructions.\n2. Observe your supervisor’s demonstration.\n3. Practise under supervision and discuss your questions.',
            'url': '',
          },
      ],
    },
];
