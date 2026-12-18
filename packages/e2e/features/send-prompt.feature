Feature: Send a prompt

  Scenario: The reply streams into the transcript and comes back after a daemon restart
    Given the viewport is 1440x900
    And the app is open
    And I open the scratch project
    And I start a new Haiku session
    When I send "Reply with exactly: OK"
    Then I see my prompt in the transcript
    And I see a reply from Claude
    And the turn has finished
    And I capture "reply"
    When I restart the daemon
    Then the app is connected
    When I reload the page
    Then I see my prompt in the transcript
    And I see a reply from Claude
    And I capture "after-restart"

  # The CLI holder (docs/spec.md "CLI holder"): the fake CLI's turn waits for the scenario, so it is still running when the daemon is killed.
  Scenario: A running turn continues after the daemon crashes
    Given the viewport is 1440x900
    And the app is open on a daemon whose Claude sessions run the fake CLI with a transcript
    And I start a new Haiku session on the fake CLI
    When I send "Run the long task"
    Then I see my prompt in the transcript
    When the daemon crashes and starts again
    Then the turn is still running
    And no session shows it was interrupted
    And the same CLI process runs the session
    And I capture "turn-running-after-crash"
    When the fake CLI ends the turn with the suggestion ""
    Then I see a reply from Claude
    And the turn has finished
    And the same CLI process runs the session
    And I capture "turn-finished-after-crash"
    When I send "Run the next task"
    And the fake CLI ends the turn with the suggestion ""
    Then the turn has finished
    And the same CLI process runs the session

  # GH-1287: a quit (SIGTERM, as a launcher script restart) ends the held CLI; the restarted daemon marks the session interrupted.
  Scenario: A turn that a daemon quit ended is marked interrupted and resumes with one click
    Given the viewport is 1440x900
    And the app is open on a daemon whose Claude sessions run the fake CLI with a transcript
    And I start a new Haiku session on the fake CLI
    When I send "Run the next task"
    And the fake CLI ends the turn with the suggestion ""
    Then the turn has finished
    When I send "Run the long task"
    Then I see my prompt in the transcript
    When the daemon quits and starts again
    Then the session shows it was interrupted
    And I capture "interrupted-after-quit"
    When I resume the interrupted session from the toast
    Then I see my prompt "continue" in the transcript
    When the fake CLI ends the turn with the suggestion ""
    Then the turn has finished
    And no session shows it was interrupted
    And I capture "resumed"

  Scenario: A pending permission request is asked again after a daemon crash
    Given the viewport is 1440x900
    And the app is open on a daemon whose Claude sessions run the fake CLI with a transcript
    And I start a new Haiku session on the fake CLI
    When I send "WRITE-PROBE"
    Then I see a permission request
    When the daemon crashes and starts again
    Then I see a permission request
    And the same CLI process runs the session
    And I capture "permission-after-crash"
    When I allow the permission request
    And the fake CLI ends the turn with the suggestion ""
    Then I see a reply from Claude
    And the turn has finished
    And I capture "permission-answered-after-crash"
