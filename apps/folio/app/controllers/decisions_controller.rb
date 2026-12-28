class DecisionsController < ApplicationController
  def create
    @estimate = Estimate.find(params.expect(:estimate_id))
    raise Estimate::Forbidden unless current_user.manager?

    decision = params.expect(decision: %i[outcome note revision])
    @estimate.decide!(decision[:outcome], by: current_user, revision: decision[:revision], note: decision[:note])
    redirect_to @estimate, status: :see_other, notice: "#{@estimate.reference} #{@estimate.status}"
  rescue ActiveRecord::RecordInvalid => error
    @estimate.reload
    @decision = error.record
    render "estimates/show", status: :unprocessable_entity
  rescue Estimate::Conflict
    @estimate.reload
    @decision = Event.new(note: decision[:note])
    @refused = {"approved" => "Your approval was not recorded", "declined" => "Your decline was not recorded"}
      .fetch(decision[:outcome], "Your decision was not recorded")
    render "estimates/show", status: :conflict
  end
end
