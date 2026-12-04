import 'package:material_ui/material_ui.dart';

import 'session_controller.dart';

class RestaurantListPage extends StatelessWidget {
  const RestaurantListPage({super.key, required this.session});

  final SessionController session;

  @override
  Widget build(BuildContext context) {
    final restaurants = session.restaurants;
    return ListView(
      padding: const EdgeInsets.all(24),
      children: [
        Text(
          'Your restaurants',
          style: Theme.of(context).textTheme.headlineMedium,
        ),
        const SizedBox(height: 20),
        if (restaurants != null) ...[
          if (restaurants.isEmpty)
            const Text('You have no accessible restaurants.'),
          for (final id in restaurants) ListTile(title: Text(id)),
        ],
        if (!session.isBusy && restaurants == null)
          FilledButton(
            onPressed: session.retryDiscovery,
            child: const Text('Retry'),
          ),
        OutlinedButton(
          onPressed: session.signOut,
          child: const Text('Sign out'),
        ),
        if (session.isBusy)
          const LinearProgressIndicator(semanticsLabel: 'Loading restaurants'),
        if (session.message case final String message)
          Semantics(liveRegion: true, child: Text(message)),
      ],
    );
  }
}
