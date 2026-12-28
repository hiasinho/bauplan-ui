require "test_helper"

class BookingLockTest < ActionDispatch::IntegrationTest
  # A fixture transaction would already own SQLite's writer lock.
  self.use_transactional_tests = false

  teardown do
    next unless @show

    @show.admissions.delete_all(:delete_all)
    @show.bookings.delete_all(:delete_all)
    @show.destroy!
  end

  { showtime: "the clock reaches showtime", reschedule: "the writer moves showtime into the past" }.each do |event, reason|
    test "queued reservation leaves the review unreserved when #{reason}" do
      draft = review
      behind_writer(event) { reserve(draft) }
      assert_response :conflict
      assert_includes response.body, "film has started"
      assert_nil draft.reload.reserved_at
      assert_empty draft.admissions
    end

    test "queued cancellation keeps the booking and all seats when #{reason}" do
      booking = confirmed_booking
      behind_writer(event) { cancel(booking) }
      assert_response :conflict
      assert_includes response.body, "film has started"
      assert booking.reload.reserved_at?
      assert_equal %w[A1 A2], booking.admissions.order(:seat).pluck(:seat)
    end
  end

  test "a busy reservation offers a retry without claiming seats" do
    draft = review
    behind_writer { reserve(draft) }
    assert_retry "Reserve for $16"
    assert_nil draft.reload.reserved_at
    assert_empty draft.admissions
    reserve(draft)
    assert_response :see_other
    assert_equal 2, draft.admissions.count
  end

  test "a busy cancellation offers a retry without releasing seats" do
    booking = confirmed_booking
    behind_writer { cancel(booking) }
    assert_retry "Yes, cancel booking"
    assert booking.reload.reserved_at?
    assert_equal 2, booking.admissions.count
    cancel(booking)
    assert_response :see_other
    refute Booking.exists?(booking.id)
    assert_empty @show.admissions
  end

  private

  def confirmed_booking
    booking = review
    reserve(booking)
    assert_response :see_other
    get cancel_booking_path(booking)
    assert_response :success
    booking.reload
  end

  def cancel(booking)
    delete booking_path(booking), params: { authenticity_token: token }
  end

  def assert_retry(label)
    assert_response :service_unavailable
    assert_equal "1", response.headers["Retry-After"]
    clean_response
    assert_includes response.body, "try again"
    assert_select "button[type=submit]", text: label
  end

  # SQLite signals the exact instant the request queues. Returning false
  # simulates an expired busy timeout without making the test sleep.
  def behind_writer(event = :timeout)
    connection = Booking.lease_connection
    db = connection.raw_connection
    connection.enable_lazy_transactions!
    waited = false
    SQLite3::Database.open(Booking.connection_db_config.database) do |writer|
      writer.transaction(:immediate)
      db.busy_handler do
        waited = true
        next false unless writer.transaction_active?

        case event
        when :timeout then next false
        when :showtime then travel_to @show.starts_at
        when :reschedule
          writer.execute("UPDATE screenings SET starts_at = ? WHERE id = ?", [1.minute.ago.utc.to_fs(:db), @show.id])
        end
        writer.commit
      end
      yield
      assert waited, "request did not wait for the other writer"
    ensure
      db.busy_handler_timeout = Booking.connection_db_config.configuration_hash.fetch(:timeout)
    end
  end
end
