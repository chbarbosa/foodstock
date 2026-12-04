import 'package:material_ui/material_ui.dart';

import 'session_controller.dart';

class SignInPage extends StatefulWidget {
  const SignInPage({super.key, required this.email, required this.session});

  final TextEditingController email;
  final SessionController session;

  @override
  State<SignInPage> createState() => _SignInPageState();
}

class _SignInPageState extends State<SignInPage> {
  final _password = TextEditingController();
  bool _missingFields = false;

  @override
  void dispose() {
    _password.dispose();
    super.dispose();
  }

  void _submit() {
    if (widget.session.isBusy) return;
    final email = widget.email.text.trim();
    final password = _password.text;
    if (email.isEmpty || password.isEmpty) {
      setState(() => _missingFields = true);
      return;
    }

    FocusScope.of(context).unfocus();
    _password.clear();
    _missingFields = false;
    widget.session.signIn(email, password);
  }

  @override
  Widget build(BuildContext context) {
    final busy = widget.session.isBusy;
    final message = _missingFields
        ? 'Enter your email and password.'
        : widget.session.message;
    return ListView(
      padding: const EdgeInsets.all(24),
      children: [
        Text('Sign in', style: Theme.of(context).textTheme.headlineMedium),
        const SizedBox(height: 20),
        TextField(
          controller: widget.email,
          enabled: !busy,
          decoration: const InputDecoration(labelText: 'Email'),
          keyboardType: TextInputType.emailAddress,
          textInputAction: TextInputAction.next,
          autocorrect: false,
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _password,
          enabled: !busy,
          decoration: const InputDecoration(labelText: 'Password'),
          obscureText: true,
          enableSuggestions: false,
          autocorrect: false,
          enableIMEPersonalizedLearning: false,
          onSubmitted: (_) => _submit(),
        ),
        const SizedBox(height: 20),
        FilledButton(
          onPressed: busy ? null : _submit,
          child: const Text('Sign in'),
        ),
        if (busy) const LinearProgressIndicator(semanticsLabel: 'Signing in'),
        if (message != null) Semantics(liveRegion: true, child: Text(message)),
      ],
    );
  }
}
