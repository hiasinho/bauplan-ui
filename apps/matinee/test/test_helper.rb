ENV["RAILS_ENV"] = "test"
ENV.delete("MATINEE_BROWSER_RUN")
require_relative "../config/environment"
require "rails/test_help"

ActiveRecord::Migration.verbose = false
ActiveRecord::Base.connection_pool.migration_context.migrate

class ActionDispatch::IntegrationTest
  setup do
    travel_to Time.zone.local(2030, 3, 10, 9)
    @show = Screening.create!(film: "tide", starts_at: 1.day.from_now, price: 8)
    @details = { name: "Rosa Fox", email: "rosa@example.org", seats: %w[A1 A2] }
  end

  def token
    css_select('meta[name="csrf-token"]').first["content"]
  end

  def clean_response
    assert_empty BauplanUI.lint_html(response.body, document: true)
  end

  def review(details = @details)
    get screening_path(@show)
    assert_response :success
    clean_response
    post screening_bookings_path(@show), params: { authenticity_token: token, booking: details }
    assert_response :see_other
    follow_redirect!
    assert_response :success
    clean_response
    Booking.find(request.path_parameters[:id])
  end

  def reserve(draft, version = draft.lock_version)
    post reserve_booking_path(draft), params: { authenticity_token: token, lock_version: version }
  end
end
