# Action plans

- Action plans (action_plans + append-only action_plan_updates) are read-only tables: plans are created and changed only through the create_action_plan / update_action_plan RPCs, which write the log row and the in-app notifications (kind 'action_plan'); plans are cancelled, never deleted. Which residual levels need a plan (actionPlanLevels in the company's scale set, read with needsActionPlan) and the "no validation without a plan" check live in the app, because scores are not stored. Why: Risk must see who changed each plan and when, and the levels are the bank's to change.
