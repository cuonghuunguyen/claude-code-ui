Feature: OpenCode 2 engine (GH-863)

  # Needs a real OpenCode 2 binary (E2E_OPENCODE2_BIN, 2.3.0 or newer). The model is a local fake (support/fake-model.ts): no login, no provider;
  # each prompt names what the fake does. Only structure is asserted.
  Scenario Outline: OpenCode 2 prompts and asks before a command at <width>x<height>
    Given the viewport is <width>x<height>
    And OpenCode 2 is set up in a scratch project with a local fake model
    And I choose the engine "OpenCode"
    When I pick the permission mode "Ask before edits"
    And I send the first prompt "Run echo"
    Then I see a permission request
    And the page has no horizontal scroll
    And I capture "permission"
    When I allow the permission request
    Then the permission request is gone
    And the "echo hi" tool call is finished
    And the turn has finished
    And the page has no horizontal scroll
    And I capture "finished"

    Examples:
      | width | height |
      | 1440  | 900    |
      | 390   | 844    |

  # Auto mode (GH-1195): the classifier is the fake model too (it answers by the action: `danger` blocks with a category, `unsure` asks, else allows). "Run batch" sends three parallel calls (one, danger, two): the two allowed run, the blocked one is rejected after them, no card (GH-1213).
  Scenario Outline: OpenCode 2 auto mode allows, blocks and asks at <width>x<height>
    Given the viewport is <width>x<height>
    And OpenCode 2 is set up in a scratch project with a local fake model
    And I choose the engine "OpenCode"
    When I pick the permission mode "Auto mode"
    And I send the first prompt "Run echo"
    Then the "echo hi" tool call is finished
    And the "echo hi" tool call has no auto mode note
    And I see no permission request
    And I capture "auto-allowed"
    When I send "Run batch"
    Then the "echo one" tool call is finished
    And the "echo two" tool call is finished
    And I see the auto mode note "[Destruction]"
    And I see no permission request
    And the turn has finished
    And I capture "auto-batch"
    When I send "Run unsure"
    Then I see a permission request
    And I capture "auto-unsure"
    When I allow the permission request
    Then the turn has finished
    And the page has no horizontal scroll

    Examples:
      | width | height |
      | 1440  | 900    |
      | 390   | 844    |

  Scenario: OpenCode 2 deny, Stop and allow always on a permission card
    Given the viewport is 1440x900
    And OpenCode 2 is set up in a scratch project with a local fake model
    And I choose the engine "OpenCode"
    When I pick the permission mode "Ask before edits"
    And I send the first prompt "Run danger"
    Then I see a permission request
    When I deny the permission request
    Then the permission request is gone
    And the "echo danger" tool call is denied
    And the turn has finished
    And I capture "denied"
    When I send "Run unsure"
    Then I see a permission request
    And I capture "open-card"
    When I stop the turn from the permission card
    Then the permission request is gone
    And the turn has finished
    And I capture "stopped"
    When I send "Run echo"
    Then I see a permission request
    When I allow the permission request always
    Then the permission request is gone
    And the "echo hi" tool call is finished
    And the turn has finished
    And I capture "allowed-always"
