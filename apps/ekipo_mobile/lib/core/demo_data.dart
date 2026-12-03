import 'dart:convert';

import 'repository.dart';

/// Isolated device-only showcase. No API is constructed and nothing is uploaded.
/// A cold start restores the examples; edits are held only for this process.
class ShowcaseRepository implements EkipoRepository {
  final String department;
  ShowcaseRepository({this.department = 'dining'});
  String? _value;
  @override
  Future<String?> read() async => _value ?? jsonEncode(_snapshot());
  @override
  Future<void> write(String value) async {
    _value = value;
  }

  Map<String, dynamic> _snapshot() {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final titles = [
      'Подготовка на салона за вечеря',
      'Приемане на доставка — зеленчуци',
      'Проверка на кафе машината',
      'Ново сезонно бар меню',
      'Инвентаризация на чашите',
      'Потвърждение на резервациите за събота',
      'Обучение на нов колега',
      'Седмична проверка на хигиената',
    ];
    final states = [
      'progress',
      'new',
      'blocked',
      'review',
      'done',
      'new',
      'progress',
      'done',
    ];
    return {
      'version': 1,
      'tenant': 'casa',
      'language': 'bg',
      'active': null,
      'tasks': List.generate(
        titles.length,
        (i) => {
          'id': 'demo-task-$i',
          'title': titles[i],
          'department': ['dining', 'kitchen', 'bar'][i % 3],
          'priority': ['high', 'urgent', 'normal', 'low'][i % 4],
          'status': states[i],
          'due': today
              .add(Duration(days: i == 2 ? -1 : i % 3))
              .toIso8601String(),
        },
      ),
      'messages': List.generate(
        6,
        (i) => {
          'id': 'demo-message-$i',
          'author': ['Мария · управител', 'Иван · кухня', 'Elena'][i % 3],
          'text': [
            'Добро утро! Днес очакваме група от 12 гости в 19:00.',
            'Доставката пристигна. Проверявам количествата и качеството.',
            'Ще подготвя масите до 18:30.',
            'Прикачвам задачата за подготовката на салона.',
            'Новото меню е готово за преглед.',
            'Благодаря, екип!',
          ][i],
          'createdAt': now
              .subtract(Duration(minutes: 90 - i * 12))
              .toIso8601String(),
          'taskId': i == 3 ? 'demo-task-0' : null,
        },
      ),
      'shifts': [
        for (var i = -7; i <= 21; i++)
          if (i % 7 != 5 && i % 7 != 6)
            {
              'date': today.add(Duration(days: i)).toIso8601String(),
              'start': i.isEven ? '10:00' : '14:00',
              'end': i.isEven ? '18:00' : '22:00',
              'department': department,
            },
      ],
      'sessions': [
        for (var i = 1; i <= (now.day > 4 ? 4 : now.day - 1); i++)
          {
            'start': DateTime(now.year, now.month, i, 10).toIso8601String(),
            'end': DateTime(now.year, now.month, i, 18).toIso8601String(),
          },
      ],
    };
  }
}

List<Map<String, dynamic>> demoPayroll() => [
  {
    'id': 1,
    'name': 'Елена Петрова · салон',
    'hoursWorked': 24.0,
    'estimatedGross': 288.0,
    'hourlyRate': 12.0,
    'hasUnratedTime': false,
  },
  {
    'id': 2,
    'name': 'Иван Димитров · кухня',
    'hoursWorked': 32.5,
    'estimatedGross': 520.0,
    'hourlyRate': 16.0,
    'hasUnratedTime': false,
  },
  {
    'id': 3,
    'name': 'Мария Иванова · управител',
    'hoursWorked': 28.0,
    'estimatedGross': 504.0,
    'hourlyRate': 18.0,
    'hasUnratedTime': false,
  },
  {
    'id': 4,
    'name': 'Николай Георгиев · бар',
    'hoursWorked': 20.25,
    'estimatedGross': 283.50,
    'hourlyRate': 14.0,
    'hasUnratedTime': false,
  },
  {
    'id': 5,
    'name': 'Анна Стоянова · нов служител',
    'hoursWorked': 8.0,
    'estimatedGross': 0.0,
    'hourlyRate': null,
    'hasUnratedTime': true,
  },
];
